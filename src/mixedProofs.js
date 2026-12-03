export function sameAgeDivision(a, b) {
  return a.modalityId === b.modalityId &&
    (a.birthYearStart ?? null) === (b.birthYearStart ?? null) &&
    (a.birthYearEnd ?? null) === (b.birthYearEnd ?? null) &&
    (a.birthYearStart != null || a.name.replace(/\s*[·–-]\s*(misto|feminino|masculino)$/i, '').trim().toLowerCase() ===
      b.name.replace(/\s*[·–-]\s*(misto|feminino|masculino)$/i, '').trim().toLowerCase());
}

export function isMixedProof(category, proof) {
  return Boolean(category && proof && !category.gender && !proof.gender);
}

export function withoutMixedSuffix(name) {
  return name.replace(/\s*[·–-]?\s+Misto$/i, '');
}

export function athleteCategoryOptions(categories, gender) {
  return categories.filter(category => {
    if (category.gender) return category.gender === gender;
    if (!category.proofs?.some(proof => isMixedProof(category, proof))) return true;
    return !categories.some(other => other.gender && other.gender === gender && sameAgeDivision(category, other));
  });
}
