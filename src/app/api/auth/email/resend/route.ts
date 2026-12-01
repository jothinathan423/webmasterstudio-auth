import { publicPost } from "@/server/auth/route";
import { resendEmailJourney } from "@/server/auth/service";
import { str } from "@/server/http";

export const POST = publicPost((body, ctx) => resendEmailJourney({ enrollmentId: str(body.enrollmentId, 64), ...ctx }));
