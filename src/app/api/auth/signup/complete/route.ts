import { publicPost } from "@/server/auth/route";
import { completeSignup } from "@/server/auth/service";
import { str } from "@/server/http";

export const POST = publicPost((body, ctx) =>
  completeSignup({
    enrollmentId: str(body.enrollmentId, 64),
    proof: str(body.proof, 200),
    password: typeof body.password === "string" ? body.password.slice(0, 1024) : "",
    remember: body.remember === true,
    displayName: str(body.displayName, 80),
    ...ctx,
  }),
);
