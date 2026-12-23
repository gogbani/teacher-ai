/**
 * Server-side curriculum access rules.
 *
 * The locked selection of an account is the ONLY input these helpers trust:
 * never query parameters, never the browser's stored demo data. They are
 * pure functions so the rules can be unit-tested before the account layer
 * (auth, email verification, privacy policy) is approved and wired in.
 */
import type { CurriculumTreeStage } from './curriculum';

export interface CurriculumTree {
  totalSubjects: number;
  updatedAt: string;
  stages: CurriculumTreeStage[];
}

export type StudentLevel = 'school' | 'university';

/** What an account has locked. School accounts carry stage + class (the
 *  class name already encodes the branch, e.g. "الرابع علمي"). */
export interface CurriculumSelection {
  level: StudentLevel;
  stage?: string;
  className?: string;
}

export type SelectionValidation =
  | { ok: true; kind: 'school'; stage: string; className: string }
  | { ok: true; kind: 'university' }
  | { ok: false; reason: 'missing' | 'unknown-stage' | 'unknown-class' };

export type CurriculumAccess =
  | { allowed: true; stage: string; className: string }
  | { allowed: false; reason: 'university' | 'missing-selection' | 'invalid-selection' };

/**
 * Validate a school selection against the real R2 catalogue.
 * University students never choose a school grade.
 */
export function validateSelection(
  tree: CurriculumTree,
  selection: Partial<CurriculumSelection> | null | undefined,
): SelectionValidation {
  if (!selection) return { ok: false, reason: 'missing' };
  if (selection.level === 'university') return { ok: true, kind: 'university' };
  if (selection.level !== 'school') return { ok: false, reason: 'missing' };

  const stage = (selection.stage || '').trim();
  const className = (selection.className || '').trim();
  if (!stage || !className) return { ok: false, reason: 'missing' };

  const stageEntry = (tree.stages || []).find((s) => s.stage === stage);
  if (!stageEntry) return { ok: false, reason: 'unknown-stage' };

  const classEntry = (stageEntry.classes || []).find((c) => c.className === className);
  if (!classEntry) return { ok: false, reason: 'unknown-class' };

  return { ok: true, kind: 'school', stage: stageEntry.stage, className: classEntry.className };
}

/** Decide what curriculum an account may read. Denied is never a default grade. */
export function resolveCurriculumAccess(
  tree: CurriculumTree,
  selection: Partial<CurriculumSelection> | null | undefined,
): CurriculumAccess {
  if (selection && selection.level === 'university') {
    return { allowed: false, reason: 'university' };
  }
  const validated = validateSelection(tree, selection);
  if (validated.ok && validated.kind === 'school') {
    return { allowed: true, stage: validated.stage, className: validated.className };
  }
  if (validated.ok) return { allowed: false, reason: 'university' };
  return {
    allowed: false,
    reason: validated.reason === 'missing' ? 'missing-selection' : 'invalid-selection',
  };
}

/**
 * Filter the catalogue to the locked selection.
 * A denied account gets an EMPTY tree, never the full catalogue and never
 * another grade's content.
 */
export function filterCurriculumTree(tree: CurriculumTree, access: CurriculumAccess): CurriculumTree {
  if (!access.allowed) {
    return { totalSubjects: 0, updatedAt: tree.updatedAt, stages: [] };
  }
  const stages = (tree.stages || [])
    .filter((s) => s.stage === access.stage)
    .map((s) => ({
      ...s,
      classes: (s.classes || [])
        .filter((c) => c.className === access.className)
        .map((c) => ({ ...c, subjects: c.subjects || [] })),
    }))
    .filter((s) => s.classes.length > 0);
  const totalSubjects = stages.reduce(
    (sum, s) => sum + s.classes.reduce((n, c) => n + c.subjects.length, 0),
    0,
  );
  return { totalSubjects, updatedAt: tree.updatedAt, stages };
}

/**
 * Guard for direct links, refreshes and book previews/downloads:
 * a subject path is readable only inside the locked stage and class.
 */
export function canReadSubjectPath(
  subjectPath: string,
  access: CurriculumAccess,
): boolean {
  if (!access.allowed) return false;
  const [stage, className] = String(subjectPath || '').split('/');
  return stage === access.stage && className === access.className;
}
