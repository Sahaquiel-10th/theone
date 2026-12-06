export function canUseQianhui(user: { role?: string; username?: string } | null | undefined): boolean {
  return user?.role === 'admin' || user?.username === '千汇';
}
