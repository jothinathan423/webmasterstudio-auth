import { publicPost } from "@/server/auth/route";
import { signInWithPassword } from "@/server/auth/service";
import { str } from "@/server/http";

export const POST = publicPost((body, ctx) =>
  signInWithPassword({
    email: str(body.email, 320),
    password: typeof body.password === "string" ? body.password.slice(0, 1024) : "",
    remember: body.remember === true,
    mode: body.mode === "personal" || body.mode === "business" ? body.mode : undefined,
    ...ctx,
  }),
);
