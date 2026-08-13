// apps/patient-app/src/pages/ProfilePage.tsx
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { usePatientProfile, useUpdateProfile } from "../hooks/usePatient";

const schema = z.object({
  phone_number: z.string().optional(),
  date_of_birth: z.string().optional(), // input type="date" trả về string "YYYY-MM-DD"
  gender: z.string().optional(),
  address: z.string().optional(),
  blood_type: z.string().optional(),
  medical_history: z.string().optional(),
});
type FormData = z.infer<typeof schema>;

export default function ProfilePage() {
  const { data: profile, isLoading } = usePatientProfile();
  const updateProfile = useUpdateProfile();
  const [editing, setEditing] = useState(false);

  const { register, handleSubmit, reset } = useForm<FormData>({ resolver: zodResolver(schema) });

  if (isLoading) return <div>Đang tải...</div>;
  if (!profile) return null;

  const startEdit = () => {
    reset({
      phone_number: profile.phone_number ?? "",
      date_of_birth: profile.date_of_birth ?? "",
      gender: profile.gender ?? "",
      address: profile.address ?? "",
      blood_type: profile.blood_type ?? "",
      medical_history: profile.medical_history ?? "",
    });
    setEditing(true);
  };

  const onSubmit = (data: FormData) => {
    updateProfile.mutate(data, { onSuccess: () => setEditing(false) });
  };

  if (!editing) {
    return (
      <div className="max-w-lg mx-auto mt-10 space-y-2">
        <h1 className="text-xl font-semibold">{profile.full_name}</h1>
        <p className="text-gray-500">{profile.email}</p>
        <p>SĐT: {profile.phone_number ?? "Chưa cập nhật"}</p>
        <p>Ngày sinh: {profile.date_of_birth ?? "Chưa cập nhật"}</p>
        <p>Nhóm máu: {profile.blood_type ?? "Chưa cập nhật"}</p>
        <p>Tiền sử bệnh: {profile.medical_history ?? "Chưa cập nhật"}</p>
        <button onClick={startEdit} className="bg-blue-600 text-white rounded px-4 py-2">
          Chỉnh sửa
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="max-w-lg mx-auto mt-10 space-y-3">
      <input {...register("phone_number")} placeholder="Số điện thoại" className="w-full border rounded p-2" />
      <input {...register("date_of_birth")} type="date" className="w-full border rounded p-2" />
      <input {...register("gender")} placeholder="Giới tính" className="w-full border rounded p-2" />
      <input {...register("address")} placeholder="Địa chỉ" className="w-full border rounded p-2" />
      <input {...register("blood_type")} placeholder="Nhóm máu" className="w-full border rounded p-2" />
      <textarea {...register("medical_history")} placeholder="Tiền sử bệnh" className="w-full border rounded p-2" />

      <div className="flex gap-2">
        <button type="submit" disabled={updateProfile.isPending} className="bg-blue-600 text-white rounded px-4 py-2">
          {updateProfile.isPending ? "Đang lưu..." : "Lưu"}
        </button>
        <button type="button" onClick={() => setEditing(false)} className="border rounded px-4 py-2">
          Huỷ
        </button>
      </div>
    </form>
  );
}