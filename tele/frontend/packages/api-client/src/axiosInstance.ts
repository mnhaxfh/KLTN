import axios, { CanceledError, type AxiosRequestConfig, type InternalAxiosRequestConfig } from 'axios';
import { configureSessionLogin, revokeSession } from './sessionRevocation';
import { configureTeleSession, teleSessionsEnabled, renewTeleSession, getTeleRequestContext,
  getTeleSessionGeneration, isTeleRequestCurrent } from './browserSession';
import type { TeleSessionOptions } from './browserSession';
import { getOrRestoreTeleRequestContext } from './requestSession';

interface SessionRequest extends InternalAxiosRequestConfig {
  _teleGeneration?: number;
  _teleRetried?: boolean;
  _teleAdapter?: AxiosRequestConfig['adapter'];
}

const unauthenticated = new Set(['/auth/sso/consume', '/auth/sso/verify', '/auth/login', '/auth/register']);
const safeMethods = new Set(['get', 'head', 'options']);

export function createApiClient(
  baseURL: string,
  loginUrl = "http://localhost:3001/?login=1",
  sessionOptions?: TeleSessionOptions,
) {
  configureSessionLogin(loginUrl);
  configureTeleSession(sessionOptions, baseURL, loginUrl);
  const instance = axios.create({ baseURL });

  instance.interceptors.request.use((config: SessionRequest) => {
    if (!teleSessionsEnabled()) {
      const token = localStorage.getItem('access_token');
      if (token) config.headers.set('Authorization', `Bearer ${token}`);
      return config;
    }
    if (unauthenticated.has(config.url ?? '')) {
      config.headers.delete('Authorization');
      return config;
    }
    // Capture ownership synchronously at the caller. The adapter also checks at
    // dispatch so a pending renewal can never send A's operation as B.
    const generation = config._teleGeneration ?? getTeleSessionGeneration();
    config._teleGeneration = generation;
    const originalAdapter = config._teleAdapter ?? config.adapter ?? instance.defaults.adapter;
    config._teleAdapter = originalAdapter;
    config.adapter = async request => {
      let context = getTeleRequestContext();
      if (!context && !config._teleRetried && !request.signal?.aborted) {
        context = await getOrRestoreTeleRequestContext(generation);
      }
      if (request.signal?.aborted || context?.generation !== generation || !isTeleRequestCurrent(generation)) {
        throw new CanceledError('Phiên đăng nhập Tele không còn sẵn sàng.');
      }
      request.headers.set('Authorization', `Bearer ${context.token}`);
      return axios.getAdapter(originalAdapter)(request);
    };
    return config;
  }, (error: unknown) => { throw error; }, { synchronous: true });

  instance.interceptors.response.use(
    (res) => {
      const generation = (res.config as SessionRequest)._teleGeneration;
      if (generation !== undefined && !isTeleRequestCurrent(generation)) {
        throw new CanceledError('Phiên đăng nhập Tele đã thay đổi.');
      }
      return res;
    },
    async (error) => {
      const config: SessionRequest | undefined = error.config;
      const generation = config?._teleGeneration;
      if (generation !== undefined && generation !== getTeleSessionGeneration()) {
        throw new CanceledError('Phiên đăng nhập Tele đã thay đổi.');
      }
      if (error.response?.status !== 401) {
        if (generation !== undefined && !isTeleRequestCurrent(generation)) {
          throw new CanceledError('Phiên đăng nhập Tele không còn sẵn sàng.');
        }
        throw error;
      }
      if (!teleSessionsEnabled()) {
        revokeSession();
        throw error;
      }
      // SSO/login do not consume a credential from this adapter or trigger renewal.
      if (!config || generation === undefined || config._teleRetried || config.signal?.aborted) {
        if (generation !== undefined && !isTeleRequestCurrent(generation)) {
          throw new CanceledError('Phiên đăng nhập Tele không còn sẵn sàng.');
        }
        throw error;
      }
      let outcome;
      try {
        outcome = await renewTeleSession();
      } catch (failure) {
        if (!isTeleRequestCurrent(generation)) {
          throw new CanceledError('Phiên đăng nhập Tele đã thay đổi.');
        }
        throw failure;
      }
      if (!isTeleRequestCurrent(generation)) {
        throw new CanceledError('Phiên đăng nhập Tele đã thay đổi.');
      }
      if (outcome !== 'restored') throw error;
      if (!safeMethods.has((config.method ?? 'get').toLowerCase())) throw error;
      return instance({ ...config, _teleRetried: true } as SessionRequest);
    }
  );

  return instance;
}
