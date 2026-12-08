// SillyTavern /scripts/user.js ESM 兼容层
export const currentUser = { handle: 'default-user', name: 'User', admin: true };
export function getCurrentUserHandle() {
  return currentUser.handle;
}
export function getUserAvatar() {
  return '';
}
export default { currentUser, getCurrentUserHandle, getUserAvatar };
