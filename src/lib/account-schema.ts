import { z } from "zod";

/** Mirrors the API's check on PATCH /api/v1/auth/me/email; the API is the real gate. */
export function changeEmailSchema(currentEmail: string | undefined) {
  return z.object({
    email: z
      .string()
      .trim()
      .toLowerCase()
      .min(1, "Enter the new email address")
      .max(254, "Email is too long")
      .email("Enter a valid email address")
      .refine((email) => email !== currentEmail?.toLowerCase(), {
        message: "This is already your email address",
      }),
    currentPassword: z.string().min(1, "Enter your current password"),
  });
}

export type ChangeEmailValues = z.infer<ReturnType<typeof changeEmailSchema>>;
