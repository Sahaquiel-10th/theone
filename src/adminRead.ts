/** Bound each independent read so one delayed endpoint cannot hold all of
 * management open. A late result from an adapter ignoring abort is discarded. */
export async function adminRead<T>(read: (signal: AbortSignal) => Promise<T>, limit = 20_000) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error("读取管理数据超时"));
      controller.abort();
    }, limit);
  });
  try {
    return await Promise.race([read(controller.signal), deadline]);
  } finally {
    clearTimeout(timer);
  }
}
