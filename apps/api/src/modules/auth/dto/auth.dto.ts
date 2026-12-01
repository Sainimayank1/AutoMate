import {
  emailRequestSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from "@automate/shared";
import { createZodDto } from "nestjs-zod";

export class LoginDto extends createZodDto(loginSchema) {}
export class RegisterDto extends createZodDto(registerSchema) {}
export class VerifyEmailDto extends createZodDto(verifyEmailSchema) {}
export class EmailRequestDto extends createZodDto(emailRequestSchema) {}
export class ResetPasswordDto extends createZodDto(resetPasswordSchema) {}
