import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    tailwindcss(),
    react(),
  ],
  resolve: {
    alias: {
      "@": new URL("./src", import.meta.url).pathname,
    },
  },
  build: {
    rolldownOptions: {
      output: {
        // Đồ thị build xác nhận SDK chỉ thuộc trang gọi. Tách để cache riêng,
        // không gom React/provider hoặc toàn bộ node_modules vào một vendor.
        codeSplitting: { groups: [{ name: 'livekit', test: /node_modules[\\/]livekit-client[\\/]/ }] },
      },
    },
  },
})
