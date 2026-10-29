import { z } from 'zod';

/** Mirrors the server rule: 8–128 characters, no composition requirement. */
export const passwordField = z
  .string()
  .min(8, '密码至少 8 个字符')
  .max(128, '密码不能超过 128 个字符');

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, '请输入当前密码').max(128, '密码不能超过 128 个字符'),
    newPassword: passwordField,
    confirmPassword: z.string().min(1, '请再次输入新密码'),
  })
  .strict()
  .refine((value) => value.newPassword === value.confirmPassword, {
    path: ['confirmPassword'],
    message: '两次输入的新密码不一致',
  });
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const resetCompleteSchema = z
  .object({
    token: z.string().regex(/^[A-Za-z0-9_-]{43}$/, '重置链接无效，请向管理员重新申请'),
    newPassword: passwordField,
    confirmPassword: z.string().min(1, '请再次输入新密码'),
  })
  .strict()
  .refine((value) => value.newPassword === value.confirmPassword, {
    path: ['confirmPassword'],
    message: '两次输入的新密码不一致',
  });
export type ResetCompleteInput = z.infer<typeof resetCompleteSchema>;
