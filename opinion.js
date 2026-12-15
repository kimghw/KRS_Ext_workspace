// 새 탭에는 의견서의 문항만 전달한다. 파일·자문위원 목록은 사이드패널에 머문다.
import { mountOpinion } from './src/opinionhtml.js';
import { loadWordBase } from './src/opinionword.js';

async function openOpinion() {
  const key = location.hash.slice(1);
  if (!/^opinion-[a-f0-9-]{36}$/.test(key)) throw new Error('자문 파일 탭 자문의견서 칸의 ‘위원 화면 보기’를 눌러 주세요.');
  const next = (await chrome.storage.session.get(key))[key];
  if (next) {
    sessionStorage.setItem(key, JSON.stringify(next));
    await chrome.storage.session.remove(key);
  }
  const forms = next || JSON.parse(sessionStorage.getItem(key));
  if (!forms?.length) throw new Error('작성 세션이 만료되었습니다. 자문 파일 탭에서 다시 열어 주세요.');
  await mountOpinion(forms, await loadWordBase());
}

openOpinion().catch(err => { document.body.textContent = err.message || '의견서를 열지 못했습니다.'; });
