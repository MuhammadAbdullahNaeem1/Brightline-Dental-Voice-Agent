import { z } from "zod";

/**
 * Fail loudly at boot rather than mid-call. A missing key that surfaces as a
 * 500 while a caller is on the line is the worst way to find out.
 */
const schema = z.object({
  VAPI_PRIVATE_KEY: z.string().min(1),
  VAPI_WEBHOOK_SECRET: z.string().min(16),

  GROQ_API_KEY: z.string().min(1),
  GROQ_MODEL: z.string().default("llama-3.3-70b-versatile"),

  TTS_PROVIDER: z.enum(["vapi", "elevenlabs"]).default("vapi"),
  ELEVENLABS_API_KEY: z.string().optional(),
  ELEVENLABS_VOICE_ID: z.string().optional(),

  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  TWILIO_PHONE_NUMBER: z.string().optional(),

  CALCOM_API_KEY: z.string().optional(),
  /** Real inbox used to plus-address phone callers; Cal.com rejects fake domains. */
  BOOKING_EMAIL_BASE: z.string().email().default("bookings@example.com"),
  CALCOM_EVENT_TYPE_ID: z.string().optional(),

  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),

  PUBLIC_BASE_URL: z.string().optional(),

  PRACTICE_NAME: z.string().default("Brightline Dental"),
  PRACTICE_TIMEZONE: z.string().default("America/Los_Angeles"),
  PRACTICE_FALLBACK_PHONE: z.string().optional(),

  USE_MOCKS: z
    .string()
    .default("true")
    .transform((v) => v !== "false"),
});

export const env = schema.parse(process.env);

/** Appointment length the practice books in. */
export const SLOT_MINUTES = 30;
