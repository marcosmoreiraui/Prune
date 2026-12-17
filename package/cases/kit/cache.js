// next/cache, for the copy of a file a case draws: there is nothing kept to refresh.
export const revalidatePath = () => {};
export const revalidateTag = () => {};
export const updateTag = () => {};
export const refresh = () => {};
export const cacheLife = () => {};
export const cacheTag = () => {};
export const unstable_cacheLife = cacheLife;
export const unstable_cacheTag = cacheTag;
export const unstable_noStore = () => {};
export const unstable_cache = (f) => f;
