async function login(pw) {
  if (!pw) pw = document.getElementById('pw').value;
  if (!pw) return;
  const res = await fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: pw })
  });
  if (res.ok) {
    const { token } = await res.json();
    document.cookie = 'session=' + token + '; path=/; max-age=86400; SameSite=Strict';
    localStorage.setItem('botpw', pw);
    location.reload();
  } else {
    localStorage.removeItem('botpw');
    const err = document.getElementById('err');
    err.textContent = 'Доступ запрещен. Неверный пароль.';
    setTimeout(() => err.textContent = '', 3000);
    const pwEl = document.getElementById('pw');
    if (pwEl) { pwEl.value = ''; pwEl.focus(); }
  }
}

// Контакт власника щодо доступу (змінна CONTACT на Render); не задано — блок лишається схованим
fetch('/api/contact').then(r => r.json()).then(c => {
  if (!c || !c.url) return;
  const btn = document.getElementById('contact');
  btn.href = c.url; btn.title = 'Написать по поводу доступа';
  if (c.label) document.getElementById('contact-link').textContent = c.label;
  btn.hidden = false;
}).catch(() => {});

// Автологін при відкритті сторінки
(async () => {
  const saved = localStorage.getItem('botpw');
  if (saved) {
    document.getElementById('err').textContent = 'Вхід...';
    await login(saved);
  } else {
    document.getElementById('pw').focus();
  }
})();
