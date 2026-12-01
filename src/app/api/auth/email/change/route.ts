import { publicPost } from "@/server/auth/route";
import { changeJourneyAddress } from "@/server/auth/service";
import { str } from "@/server/http";

export const POST = publicPost((body, ctx) =>
  changeJourneyAddress({ enrollmentId: str(body.enrollmentId, 64), email: str(body.email, 320), ...ctx }),
);
