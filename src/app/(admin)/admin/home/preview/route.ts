import { respondHomePreview } from "@/features/admin/data/home-preview-route";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  return respondHomePreview(request);
}
