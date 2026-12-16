// Who takes part in a project (public.project_farms: enrolled, withdrawn, completed).

/**
 * The farms taking part in a project: enrolled or done, not withdrawn. The
 * one rule every count follows (the overview, the project's cards and page,
 * "Suivi du programme", the partner portal), so a farm that left is never
 * counted in one place and not in another. Where the farms are listed, a
 * withdrawn one keeps its line, marked as such.
 */
export const takingPart = <Row extends { status: string }>(rows: Row[] | null | undefined): Row[] => (rows ?? []).filter((row) => row.status !== 'withdrawn');

/** How many of a project's farms have withdrawn: said beside a count that leaves them out. */
export const withdrawnCount = (rows: { status: string }[] | null | undefined) => (rows ?? []).length - takingPart(rows).length;
