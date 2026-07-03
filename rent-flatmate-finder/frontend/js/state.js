export function getUser() {
  const raw = localStorage.getItem('kh_user');
  return raw ? JSON.parse(raw) : null;
}

export function setSession(token, user) {
  localStorage.setItem('kh_token', token);
  localStorage.setItem('kh_user', JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem('kh_token');
  localStorage.removeItem('kh_user');
}

export function isLoggedIn() {
  return !!localStorage.getItem('kh_token');
}
