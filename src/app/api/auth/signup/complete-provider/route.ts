import { publicPost } from "@/server/auth/route";
import { completeProviderSignup } from "@/server/oauth/signup";

export const POST = publicPost((body, ctx) =>
  completeProviderSignup({
    enrollmentId: typeof body.enrollmentId === "string" ? body.enrollmentId : "",
    proof: typeof body.proof === "string" ? body.proof : "",
    remember: body.remember === true,
    displayName: typeof body.displayName === "string" ? body.displayName : undefined,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  }),
);
