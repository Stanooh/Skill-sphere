import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  validateEmailFormat,
  validatePasswordStrength,
} from "@/utils/passwordValidation";

const registrationSchema = z.object({
  name: z.string().trim().min(1),
  email: z.string(),
  password: z.string().min(1),
  role: z.enum(["learner", "mentor"]),
});

const noStore = { headers: { "Cache-Control": "no-store" } };

export async function POST(request: NextRequest) {
  if (request.headers.get("origin") !== request.nextUrl.origin) {
    return NextResponse.json(
      { error: "Please submit registration from the SkillSphere signup page." },
      { status: 403 },
    );
  }

  const parsed = registrationSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    const validationMessage =
      field === "name"
        ? "Please enter your full name."
        : field === "email"
          ? "Please enter a valid email address."
          : field === "password"
            ? "Please enter a password."
            : field === "role"
              ? "Choose Learner or Mentor to create an account."
              : "Your signup request was invalid. Please check the form and try again.";
    return NextResponse.json({ error: validationMessage }, { status: 400 });
  }
  const { name, password } = parsed.data;
  const email = validateEmailFormat(parsed.data.email);
  if (!email.isValid)
    return NextResponse.json({ error: email.error }, { status: 400 });
  const strength = validatePasswordStrength(password, {
    name,
    email: email.normalized,
  });
  if (!strength.isValid)
    return NextResponse.json(
      { error: strength.recommendations[0] },
      { status: 400 },
    );

  return NextResponse.json({ accepted: true }, noStore);
}
