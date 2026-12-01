import { publicPost } from "@/server/auth/route";
import { requestRecovery } from "@/server/auth/service";
import { str } from "@/server/http";

export const POST = publicPost((body, ctx) => requestRecovery({ email: str(body.email, 320), ...ctx }));
