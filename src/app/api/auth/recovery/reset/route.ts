import { publicPost } from "@/server/auth/route";
import { resetPassword } from "@/server/auth/service";
import { str } from "@/server/http";

export const POST = publicPost((body, ctx) =>
  resetPassword({ token: str(body.token, 200), password: typeof body.password === "string" ? body.password.slice(0, 1024) : "", ...ctx }),
);
