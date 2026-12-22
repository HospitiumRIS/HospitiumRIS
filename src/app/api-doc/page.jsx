import { notFound } from "next/navigation";
import { getApiDocs } from "@/lib/swagger";
import { getAuthenticatedUser } from "@/lib/auth-server";
import ReactSwagger from "./react-swagger";

// Reads the session, so never pre-rendered
export const dynamic = "force-dynamic";

/**
 * API documentation. In production only for signed-in global admins, or for everyone
 * when ENABLE_API_DOCS=true; otherwise the page does not exist (#32).
 */
export default async function IndexPage() {
  if (process.env.NODE_ENV === "production" && process.env.ENABLE_API_DOCS !== "true") {
    const user = await getAuthenticatedUser();
    if (user?.accountType !== "GLOBAL_ADMIN") notFound();
  }
  const spec = await getApiDocs();
  return (
    <section className="container">
      <ReactSwagger spec={spec} />
    </section>
  );
}
