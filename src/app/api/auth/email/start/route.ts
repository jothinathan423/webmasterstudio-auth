import { publicPost } from "@/server/auth/route";
import { startEmailJourney } from "@/server/auth/service";
import { str } from "@/server/http";

export const POST = publicPost((body, ctx) =>
  startEmailJourney({ email: str(body.email, 320), mode: body.mode === "business" ? "business" : "personal", strictMode: true, ...ctx }),
);
