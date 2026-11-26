import { registerHooks } from 'node:module';

// Match Vite's extensionless TypeScript resolution when running native Node tests.
registerHooks({ resolve(specifier, context, next) {
  return next(specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) ? `${specifier}.ts` : specifier, context);
} });
