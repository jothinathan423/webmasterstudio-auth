import { publicPost } from "@/server/auth/route";
import { verifyEmailJourney } from "@/server/auth/service";
import { str } from "@/server/http";

export const POST = publicPost((body, ctx) => verifyEmailJourney({ enrollmentId: str(body.enrollmentId, 64), code: str(body.code, 32), ...ctx }));
