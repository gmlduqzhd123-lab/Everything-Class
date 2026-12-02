// 엽쌤 앱 설치 도우미. 브라우저에서 설치 창을 제공하면 안내에서 바로 열 수 있다.
(() => {
  if (window.YSInstall) return;
  const root = document.documentElement;
  const dialog = document.getElementById('app-install');
  const platform = document.getElementById('install-platform');
  const instructions = document.getElementById('install-steps');
  const external = document.getElementById('install-external');
  const confirm = document.getElementById('confirm-install');
  const feedback = document.getElementById('install-feedback');
  const ua = navigator.userAgent;
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isKakao = /KAKAOTALK/i.test(ua);
  const isInApp = isKakao || /NAVER\(inapp|Instagram|FBAN|FBAV|Line\/|DaumApps|everytimeApp|; wv\)/i.test(ua);
  const isSafari = /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|EdgiOS|Edg|Whale|NAVER|DaumApps/i.test(ua);
  const standalone = matchMedia('(display-mode: standalone)');
  let pendingPrompt;
  let installedHere = false;
  let prompting = false;

  const installed = () => installedHere || standalone.matches || navigator.standalone === true;
  const steps = (...items) => '<ol>' + items.map((item) => '<li>' + item + '</li>').join('') + '</ol>';

  function guide() {
    if (isInApp) {
      const browser = isIOS ? 'Safari' : '브라우저';
      return [isKakao ? '카카오톡에서 열었을 때' : '다른 앱 안에서 열었을 때', steps(
        '앱 화면의 <strong>⋮ 또는 ⋯ 메뉴</strong>를 누르세요.',
        '<strong>' + browser + '로 열기</strong> 또는 <strong>다른 브라우저로 열기</strong>를 선택하세요.',
        '브라우저에서 <strong>앱 설치</strong>를 다시 누르세요.'
      )];
    }
    if (isIOS) {
      return ['iPhone · iPad', steps(
        isSafari ? 'Safari의 <strong>공유</strong> 버튼을 누르세요. 버튼이 보이지 않으면 페이지 메뉴에서 <strong>공유</strong>를 선택하세요.'
          : '이 페이지를 <strong>Safari</strong>로 열고 <strong>공유</strong>를 누르세요.',
        '<strong>홈 화면에 추가</strong>를 선택하세요.',
        '<strong>웹 앱으로 열기</strong> 옵션이 보이면 켠 뒤 <strong>추가</strong>를 누르세요.'
      )];
    }
    if (/Android/i.test(ua)) {
      const menu = /SamsungBrowser/i.test(ua) ? '삼성 인터넷의 <strong>≡ 메뉴</strong>' : '브라우저 오른쪽 위의 <strong>⋮ 메뉴</strong>';
      return ['Android', steps(
        menu + '를 누르세요.',
        '<strong>앱 설치</strong> 또는 <strong>홈 화면에 추가</strong>를 선택하세요.',
        '확인 창에서 <strong>설치</strong> 또는 <strong>추가</strong>를 누르세요.'
      )];
    }
    if (isSafari) return ['Mac · Safari', steps('<strong>파일 → Dock에 추가</strong>를 선택하세요.', '이름을 확인하고 <strong>추가</strong>를 누르세요.')];
    if (/Edg\//i.test(ua)) return ['컴퓨터 · Edge', steps('주소창의 <strong>설치 아이콘</strong>을 누르세요.',
      '메뉴에서 찾으려면 <strong>⋯ → 기타 도구 → 앱 → 이 사이트를 앱으로 설치</strong>를 선택하세요.')];
    if (/Whale/i.test(ua)) return ['컴퓨터 · 웨일', steps('오른쪽 위 <strong>⋯ 메뉴</strong>를 누르세요.',
      '<strong>앱 설치</strong> 또는 <strong>바로가기 만들기</strong>를 선택하세요.')];
    if (/Firefox/i.test(ua)) return ['컴퓨터 · Firefox',
      '<p>Windows의 지원 버전에서는 주소창의 <strong>웹 앱 아이콘</strong>을 누르세요. 아이콘이 보이지 않으면 Chrome이나 Edge에서 열어 주세요.</p>'];
    return ['컴퓨터', steps(
      '주소창에 <strong>설치 아이콘</strong>이 보이면 누르세요.',
      'Chrome 메뉴에서 찾으려면 <strong>⋮ → 전송, 저장, 공유 → 페이지를 앱으로 설치</strong>를 선택하세요.'
    )];
  }

  function sync() {
    root.classList.toggle('can-install', !installed());
    confirm.hidden = !pendingPrompt && !prompting;
    confirm.disabled = prompting;
  }

  function open() {
    if (installed() || dialog.open) return;
    const [label, body] = guide();
    platform.textContent = label;
    instructions.innerHTML = body;
    if (isKakao) {
      const url = new URL(location.href);
      url.hash = '';
      external.href = 'kakaotalk://web/openExternal?url=' + encodeURIComponent(url.href);
      external.textContent = (isIOS ? 'Safari' : '브라우저') + '로 열기 ↗';
      external.hidden = false;
    }
    feedback.textContent = '';
    sync();
    dialog.showModal();
  }

  addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    pendingPrompt = event;
    sync();
  });
  addEventListener('appinstalled', () => {
    const wasOpen = dialog.open;
    installedHere = true;
    pendingPrompt = undefined;
    if (wasOpen) dialog.close();
    sync();
    if (wasOpen) document.querySelector('.brand')?.focus({ preventScroll: true });
  });
  standalone.addEventListener('change', sync);
  confirm.addEventListener('click', async () => {
    if (!pendingPrompt || prompting) return;
    const current = pendingPrompt;
    pendingPrompt = undefined;
    prompting = true;
    sync();
    try {
      const choice = (await current.prompt()) ?? (await current.userChoice);
      if (choice?.outcome === 'dismissed') feedback.textContent = '설치를 취소했습니다. 안내에 따라 다시 시도할 수 있어요.';
    } catch {
      feedback.textContent = '설치 창을 열 수 없습니다. 이 화면의 안내를 따라 주세요.';
    } finally {
      prompting = false;
      sync();
      if (dialog.open && confirm.hidden) dialog.querySelector('.detail-top button').focus({ preventScroll: true });
    }
  });
  document.addEventListener('click', (event) => {
    if (!event.target.closest?.('.install-btn button, [data-ys-install]')) return;
    event.preventDefault();
    open();
  });
  sync();
  window.YSInstall = { open, canPrompt: () => Boolean(pendingPrompt), installed };
})();
