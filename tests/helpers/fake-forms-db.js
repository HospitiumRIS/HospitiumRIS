// In-memory stand-in for the Prisma calls the forms helpers make (#254).
/** Just enough of Prisma for these helpers. */
export function fakeDb() {
  const db = { configs: [], forms: [], versions: [], responses: [], proposals: [], proposalVersions: [] };
  let n = 0;
  const id = (p) => `${p}${++n}`;
  const match = (row, where = {}) => Object.entries(where).every(([k, v]) => {
    if (v && typeof v === 'object' && 'in' in v) return v.in.includes(row[k]);
    if (v && typeof v === 'object' && 'notIn' in v) return !v.notIn.includes(row[k]);
    return row[k] === v;
  });
  const client = {
    proposalFormConfig: {
      findUnique: async ({ where }) => db.configs.find((c) => c.institutionId === where.institutionId) || null,
      updateMany: async ({ where, data }) => {
        const rows = db.configs.filter((c) => match(c, where));
        rows.forEach((r) => Object.assign(r, data));
        return { count: rows.length };
      },
    },
    form: {
      create: async ({ data }) => {
        const { versions, ...rest } = data;
        const form = { id: id('form'), createdAt: new Date(Date.now() + n), ...rest };
        db.forms.push(form);
        if (versions?.create) db.versions.push({ id: id('ver'), formId: form.id, publishedAt: new Date(), ...versions.create });
        return form;
      },
      findMany: async ({ where }) => db.forms.filter((f) => match(f, where)).map((f) => ({
        ...f,
        versions: db.versions.filter((v) => v.formId === f.id).sort((a, b) => b.version - a.version).slice(0, 1),
      })),
    },
    formResponse: {
      findMany: async ({ where }) => db.responses.filter((r) => match(r, where)).map((r) => ({
        ...r,
        form: db.forms.find((f) => f.id === r.formId),
        formVersion: db.versions.find((v) => v.id === r.formVersionId),
      })),
      upsert: async ({ where, create, update }) => {
        const k = where.formId_subjectType_subjectId;
        const row = db.responses.find((r) => r.formId === k.formId && r.subjectType === k.subjectType && r.subjectId === k.subjectId);
        if (row) { Object.assign(row, update); return row; }
        const made = { id: id('resp'), createdAt: new Date(), ...create };
        db.responses.push(made);
        return made;
      },
      deleteMany: async ({ where }) => {
        const before = db.responses.length;
        db.responses = db.responses.filter((r) => !match(r, where));
        return { count: before - db.responses.length };
      },
    },
    proposal: { findUnique: async ({ where }) => db.proposals.find((p) => p.id === where.id) || null, update: async () => ({}) },
    proposalVersion: {
      findMany: async ({ where }) => db.proposalVersions.filter((v) => v.proposalId === where.proposalId),
      create: async ({ data }) => { const v = { id: id('pv'), ...data }; db.proposalVersions.push(v); return v; },
    },
    $transaction: async (fn) => fn(client),
  };
  const publish = (formId, definition) => {
    const latest = db.versions.filter((v) => v.formId === formId).sort((a, b) => b.version - a.version)[0];
    db.versions.push({ id: id('ver'), formId, version: (latest?.version || 0) + 1, definition, publishedAt: new Date() });
  };
  return { db, client, publish };
}

