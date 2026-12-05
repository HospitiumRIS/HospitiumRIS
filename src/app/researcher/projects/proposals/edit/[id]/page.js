import { redirect } from 'next/navigation';

/**
 * Proposals are edited in the same step-by-step form they are created in, so the layout
 * is the same for both. This address stays for old links and bookmarks.
 */
export default async function EditProposalRedirect({ params }) {
  const { id } = await params;
  redirect(`/researcher/projects/proposals/create?id=${encodeURIComponent(id)}`);
}
