// 가이드의 흐름 — 갈래마다 파일 하나. 여기서는 모으기만 한다. 쓰는 법은 guide/CLAUDE.md "흐름 쓰는 법".
//
// 차례가 뜻을 가진다: 엔진은 같은 갈래의 장면을 **적힌 차례로** 보아 when 이 맞는 첫 것을 지금 장면으로 삼는다. 그래서 좁은 것(떠 있는 창·고르는 중)을 앞에,
// 넓은 것을 뒤에, when 이 없는 바탕 장면을 그 갈래의 맨 끝에 하나 둔다. 어느 탭에나 있는 것(common.js — 갈래 any)은 맨 앞이다.

import common from './common.js';
import attend from './attend.js';
import consult from './consult.js';
import gongmun from './gongmun.js';
import rnd from './rnd.js';
import mail from './mail.js';
import booking from './booking.js';
import mine from './mine.js';
import settings from './settings.js';

/**
 * @typedef {ReturnType<import('../look.js').createLook>} Look
 *
 * @typedef {object} Step 할 일 하나
 * @property {string} id          장면 안에서 하나뿐인 이름
 * @property {string|string[]|((look: Look) => Element|null)} at   가리킬 자리. 여럿이 맞으면 보이는 첫 것
 * @property {string} title       할 일 한 줄 — "공문 종류를 고르세요"
 * @property {string} say         무엇을 넣고 무엇을 고르는지. 한두 문장
 * @property {string} [eg]        예시값(지어낸 것). 글칸이면 마우스가 그 자리에 쳐 보인다 — 값은 넣지 않는다
 * @property {'click'|'choose'|'type'|'select'|'drop'|'drag'|'look'} do   마우스의 시늉
 * @property {string} [among]     choose: at 안에서 짚어 보일 선택지의 selector(기본은 단추·라벨·탭)
 * @property {string} [best]      choose: 그 가운데 마지막에 누르는 시늉을 할 것의 selector
 * @property {string|((look: Look, node: Element) => Element|null)} [to]   drag: 끌어다 놓을 끝
 * @property {(look: Look) => boolean} [when]   지금 이 단계가 있는가(기본은 at 이 보이면)
 * @property {(look: Look) => boolean} [done]   끝났는가(없으면 사람이 그 자리를 눌렀을 때)
 * @property {boolean} [optional] 안 해도 된다
 * @property {boolean} [fold]     at 이 접힌 칸 안에 있으면 그 칸을 여는 단추부터 가리킨다
 * @property {string} [care]      누르면 결재·예약·메일이 실제로 나가는 단추의 주의
 *
 * @typedef {object} Can 할 수 있는 일 하나 — go 면 그 장면으로 가는 길을, at 이면 이 화면의 그 자리를 가리킨다
 * @property {string} label
 * @property {string} [go]
 * @property {Step['at']} [at]
 * @property {string} [say]
 * @property {Step['do']} [do]
 * @property {string} [eg]
 * @property {string} [care]
 * @property {(look: Look) => boolean} [when]
 *
 * @typedef {object} Scene 화면 하나
 * @property {string} id          '<갈래>.<이름>' — 질문의 답(guideAsk 의 scene)도 이 이름을 쓴다
 * @property {'attend'|'gongmun'|'rnd'|'mail'|'room'|'car'|'mine'|'settings'|'any'} mode   any 는 어느 탭에나 있는 것(머리·Help Chat 줄)
 * @property {string} title       화면 이름(열네 자 안팎)
 * @property {string} about       무엇을 하는 곳인가 한 문장
 * @property {(look: Look) => boolean} [when]   지금 이 화면인가. 없으면 그 갈래의 바탕 장면(any 면 골랐을 때만 서는 둘러보기)
 * @property {(look: Look) => string} [key]   같은 화면에서 카드·과제만 바꾸는 곳 — 이 값이 바뀌면 처음부터 안내한다
 * @property {Can[]} [can]
 * @property {Step[]} [enter]     같은 탭 안에서 이 장면으로 오는 길(탭 단추는 엔진이 가리킨다). done 이 있어야 다음으로 넘어간다
 * @property {Step[]} steps
 * @property {{ q: string, a: string }[]} [qa]   자주 묻는 것
 */

/** @type {Scene[]} */
export const FLOWS = [...common, ...attend, ...consult, ...gongmun, ...rnd, ...mail, ...booking, ...mine, ...settings];
