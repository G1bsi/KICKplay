/* render/files.js — один файл — один запит. Кілька частин часто просять ту саму картинку чи сітку в ту саму мить, коли в кеші браузера її ще нема, і вона їхала двічі.
     await grab(url)            → Blob          await grab(url, 'buf') → ArrayBuffer (щоразу своя копія, псувати можна)          await grab(url, 'json')
   Нема файла — помилка «404 адреса», наступний виклик спробує знову. forget() — після прогріву: пам'ять під завантажене більше не тримаємо. */
const M = new Map();
export function grab(url, as = 'blob') {
  let p = M.get(url); if (!p) { p = fetch(url).then(r => { if (!r.ok) throw new Error(r.status + ' ' + url); return r.blob(); }); M.set(url, p); p.catch(() => M.delete(url)); }
  return as === 'blob' ? p : p.then(b => as === 'buf' ? b.arrayBuffer() : b.text().then(JSON.parse));
}
export const forget = () => M.clear();
