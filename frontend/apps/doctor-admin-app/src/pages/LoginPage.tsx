import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Link } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { createAuthApi, useAuthStore } from "@app/api-client";
import { api } from "../api";

const authApi = createAuthApi(api);

const schema = z.object({
  email: z.string().email("Email không hợp lệ"),
  password: z.string().min(6, "Mật khẩu tối thiểu 6 ký tự"),
});
type FormData = z.infer<typeof schema>;

export default function LoginPage() {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormData>({ resolver: zodResolver(schema) });

  const navigate = useNavigate();
  const setAuth = useAuthStore((s) => s.setAuth);

  const login = useMutation({
    mutationFn: ({ email, password }: FormData) =>
      authApi.login(email, password),
    onSuccess: async (token) => {
      localStorage.setItem("access_token", token.access_token);
      const user = await authApi.me();
      setAuth(user, token.access_token);

      if (user.role === "admin" || user.role === "super_admin") {
        navigate("/admin/doctors");
      } else if (user.role === "doctor") {
        navigate("/doctor/dashboard");
      } else if (user.role === "receptionist") {
        navigate("/appointments");
      } else {
        navigate("/pending-approval");
      }
    },
  });

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 p-4">
      <form
        onSubmit={handleSubmit((data) => login.mutate(data))}
        className="w-full max-w-sm space-y-4 rounded-xl bg-white p-8 shadow"
      >
        <h1 className="text-2xl font-semibold text-gray-900">
          Đăng nhập — Bác sĩ / Admin
        </h1>

        <div className="space-y-1">
          <label className="text-sm font-medium text-gray-700">Email</label>
          <input
            {...register("email")}
            placeholder="email@example.com"
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          {errors.email && (
            <p className="text-xs text-red-500">{errors.email.message}</p>
          )}
        </div>

        <div className="space-y-1">
          <label className="text-sm font-medium text-gray-700">Mật khẩu</label>
          <input
            {...register("password")}
            type="password"
            placeholder="••••••"
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          {errors.password && (
            <p className="text-xs text-red-500">{errors.password.message}</p>
          )}
        </div>

        {login.isError && (
          <p className="rounded bg-red-50 p-2 text-sm text-red-600">
            Sai email hoặc mật khẩu. Vui lòng thử lại.
          </p>
        )}

        <button
          type="submit"
          disabled={login.isPending}
          className="w-full rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {login.isPending ? "Đang đăng nhập..." : "Đăng nhập"}
        </button>

        <p className="text-center text-sm text-gray-500">
          Chưa có tài khoản?{" "}
          <Link to="/register" className="text-blue-600 hover:underline">
            Đăng ký
          </Link>
        </p>
      </form>
    </div>
  );
}
