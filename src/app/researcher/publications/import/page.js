'use client';

import ImportPublications from '../../../../components/Publications/ImportPublications';

/**
 * Import publications. Each source saves what the researcher picks, then the page shows
 * what was added, skipped or could not be added, with Import more and Go to my library (#225).
 */
export default function ImportPublicationsPage() {
    return <ImportPublications />;
}
