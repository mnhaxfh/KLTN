import axios from "axios";

export function createApiClient(baseURL: string) {
  const instance = axios.create({ baseURL });

  instance.interceptors.request.use((config) => {
    const token = localStorage.getItem("access_token");
    if (token) config.headers.Authorization = `Bearer ${token}`;
    return config;
  });

  instance.interceptors.response.use(
    (res) => res,
    (error) => {
      if (error.response?.status === 401) {
        // Clear localStorage ngay lập tức
        localStorage.removeItem("access_token");
        localStorage.removeItem("user");
        
        // Redirect về /login — sẽ trigger logout trong useAuthStore.hydrate()
        window.location.href = "/login";
      }
      return Promise.reject(error);
    }
  );

  return instance;
}