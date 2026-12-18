# mailtrack/ — 메일 탭(회신 추적)

KRS WORKSPACE 사이드패널의 **메일** 탭. 내가 보낸 메일을 등록해 두면 받는 사람(To — 참조는 추적하지 않는다)을 조직(도메인)마다 "받을 곳" 으로 세우고, 받은 메일에서 회신을 찾아
**N/M** 으로 세며, 회신의 본문·첨부를 한곳에 모으고, 양식(xlsx·docx)으로 받은 회신을 한 파일로 합친다.

> 2026-10-15 사용자 지정(원문): "별도 폴더에 작성합니다. 근태---------------현황에서 메일수신 기능을 추가 합니다. mcp 를 이용해야하고.. 내가 보낸 메일에서 받는사람
> 참조자 또는 메일주소가 도메인이 같은 경우 이를 식별해서 등록 해줍니다. 같은 도메인 메일 수신이 보낸 거랑 같으면 완료하는데 이 숫자를 관리해 줍니다. 물론 어떤 메일을
> 내가 등록할지는 등록 기능이 있어야 겠죠. 그렇면 메일 내용과 첨부파일을 한 곳에 관리해 줍니다. docx 파일이나 excel 양식으로 작성을 요청한 경우 받아서 병합까지 할 수 있는
> 기능을 추가 합니다... 멀티에이전트로 구성해 주세요.. 지금 프로젝트와 가능한 분리해서 작성해 주시기 바랍니다."

그래서 이 폴더는 **패널과 떨어져 있다** — 바깥에서 읽어 쓰는 것은 `../rerp/mcp.js`(MCP 클라이언트)와 `../src/zip.js`(ZIP 쓰기·CRC)뿐이고, 패널과 닿는 곳은 아래 **바깥과 닿는 곳** 몇 줄뿐이다.
Claude 가 지킬 규칙은 [CLAUDE.md](CLAUDE.md). 쓰는 법(사람 눈높이)은 저장소 README 의 `## 메일 탭`.

## 흐름

```
[KR_MS365_mcp Outlook :5001] ──rerp/mcp.js(읽어 쓰기만)── mcp/outlook.js  (도구 이름·인자·응답 정규화, 오류 → kind)
   등록: mail_query_url(보낸 편지함) → mail_query_if_emaidID(상세·제목) → mail_attachment_meta(본문·첨부 목록) → mail_attachment_download(save_file:false, 인라인 바이트)
   갱신: test_handler(받은 메일 — 없으면 mail_fetch_filter) → block@krs.co.kr 알림은 제목이 닿는 것만 mail_attachment_meta(본문)로 원 메일로 풀기 → match
        → 새로 이어진 회신만 mail_attachment_meta·download
        ▼
 sync.js  (오케스트레이션 — outlook·book·vault·merge 를 주입받는다, 던지지 않는 register/refresh)
   ├─ model.js  장부 꼴·받을 곳(expectOf)·N/M(statusOf)·양식 가리기·조회 창(sinceOf)·병합 출처(sourceOf)      (순수)
   ├─ match.js  회신 분류(reply·auto·ndr·self)·점수(0~3)·잇기(matchAll)·수동 덮어쓰기                        (순수)
   ├─ block.js  메일 보안(block@krs.co.kr) 인증 요청 알림 → 원 메일(보낸 사람·제목·받는 사람), via:'block'    (순수)
   ├─ status.js 받을 곳의 보이는 상태(회신 + 서류 검사 + 인증 필요) — panel.js 와 ../src/consultshare.js 가 같이 쓴다 (순수)
   ├─ asks.js   일반 메일의 받을 것(파일·확인할 내용) — 받을 곳마다 세기·Claude 제안·회신 확인(판정은 주입받은 ask)        (시계·네트워크 없음)
   ├─ store/book.js   chrome.storage.local["mailtrackBook"] — 읽기·쓰기·줄 세운 update
   └─ store/vault.js  IndexedDB "krsMailtrack" — 본문(bodies)·첨부 바이트(files), 처음 쓸 때 연다
        ▼
 panel.js (+ panel.css)  #mail 안에 화면을 만든다 — 머리 칩·등록 대화·N/M 목록·상세·양식 병합·zip·설정(MCP 주소·내 메일 주소·연결 확인은 connRoot 가 있으면 패널 설정의 연결 갈래에 — 2026-10-16). sync 를 주입받는다
        ▼
 ooxml/{zipread,xml,xlsx,docx,merge}.js  양식 + 회신 첨부들 → 한 파일 (sync.mergeFiles 가 처음 병합할 때 import)

 index.js  위를 조립한다: createMailPanel(deps) = panel(sync(outlook, book, vault)) — sidepanel.js 가 import 하는 유일한 파일
```

## 파일

| 파일 | 하는 일 |
|---|---|
| `index.js` | 조립. `createMailPanel(deps)` → `{ wire, show, hide, reload, registerConsult, loadSettings, state }`. 검사용 바꿔 끼우기 `deps.storage`·`deps.vaultBackend`·`deps.fetch`·`deps.merge`·`deps.now`(모두 생략 가능). sync 의 기록은 `logEvent('mail', …)` 로 |
| `consultreg.js` · `sync.js` | `registerConsult`로 보낸 편지함에서 확인한 자문 메일을 등록한다. `cancelPendingConsult`는 대기 중인 자동 등록만 취소한다. |
| `consultview.js` · `consult.js` · `evidence.js` | 자문 메일의 위원별 서류 확인, 첨부 판독과 결과 검증. `saveConsultReview`로 장부에 결과를 저장한다. 회신 뒤 단계 판정(`stageOf`)은 일반 메일의 받을 것과 같이 쓴다. Claude CLI 차례(`lock`)도 받을 것과 같이 쓴다. |
| `asks.js` · `askview.js` | 일반 메일의 **받을 것**(아래 **받을 것**) — `askPeople`·`askStates`·`askCounts`·`askSummary`·`ownText`(인용 떼기)·`redact`·`readDocs`(일반 문서 글 앞부분)·`suggestAsks`·`checkAsks`, 화면은 `createAskView`(정하기·제안·저장·회신 확인·받음/안 옴) |
| `consultbundle.js` | 자문 서류 합본 — 위원의 회신 첨부를 `전문가자문의견서_성명_소속.pdf` · `전문가개인정보_성명_소속.pdf` 두 PDF 로(`buildBundles`·`sortFiles`·`placeOf`·`shortOrg`·`bundleName`). 아래 **자문 서류 합본** |
| `panel.js` · `panel.css` | 화면(모든 id·class 는 `mt` 접두). 메일 본문 HTML 은 태그를 떼어 **글자로만**(`htmlToText` → textContent), 메일에서 온 글은 전부 escape. 내려받기는 `chrome.downloads`(없으면 `<a download>`) |
| `sync.js` | `probe`·`listSent`·`register`(메일마다 실패는 `failed:[{id,message}]`)·`refresh`·`remove`·`expect`·`link`·`unlink`·`review`(수락/거부)·`counted`(= review 의 옛 이름)·`close`·`bodies`·`files`·`fetchServerCopy`·`mergeFiles`·`settings`·`book`·`load`, 받을 것 `saveAsks`·`saveAskReview`·`markAsk`, 메일 더하기·고치기 `addMail`·`detachMail`·`editExpect`·`addExpect` |
| `model.js` | `normalizeBook`·`expectOf`·`newItem`·`statusOf`·`sinceOf`·`sourceOf`·`templateKind`·`normalizeSubject`·`domainOf`, `REVIEW_STATES`(pending·accepted·rejected), 받을 것 `normalizeAsks`·`hasAsks`·`ASK_KINDS`, 더한 메일 `normalizeFollowup`·`mailIdsOf` |
| `match.js` | `classify`·`keyOf`·`scoreOf`·`matchAll`(opts.autoCount)·`applyReplies`·`setExpect`·`linkReply`·`unlinkReply`·`setReview`·`setCounted`(= setReview), 메일 더하기·고치기 `headsOf`·`attachMail`·`detachMail`·`editExpect`·`addExpect`·`relatedOf` |
| `block.js` | `BLOCK_FROM`·`isBlockFrom`·`isNotice`(스팸 리포트 빼고)·`noticeSubject`(꼬리 `[인증 요청] …` 떼기)·`mayMatch`(본문을 받아 볼 알림)·`parseNotice`(본문 표)·`unwrapNotice` |
| `mcp/outlook.js` | `createOutlook({ url, userEmail, fetch })` → `probe`·`run(api => …)`(세션 하나에 여러 도구)·`listSent`·`fetchDetails`·`fetchInbox`·`attachmentMeta`·`downloadAll`·`saveOnServer`, `describe(e)` |
| `store/book.js` · `store/vault.js` | 장부(줄 세운 `update`, `onChange`) · 금고(`idbBackend`·`memoryBackend`, `putBody`·`putFile`·`bodies`·`files`·`removeItem`·`usage`) |
| `ooxml/zipread.js` · `xml.js` · `xlsx.js` · `docx.js` · `merge.js` | ZIP 읽기(store·deflate, CRC·크기·항목 수 한도) · XML 손질 · 엑셀 병합 · 워드 병합 · 입구(`mergeKind`·`mergedName`·`mergeOffice`) |
| `test/` | 아래 **검사** |

## 메일 화면

- **회신 추적**에서 진행 중·완료 건수, Outlook 연결 상태, 마지막 갱신 시간을 확인하고 **메일 등록**으로 보낸 메일을 고른다. 연결 도구 수와 갱신 상세 건수는 각 상태의 툴팁에 있다.
- 상세의 첫 카드는 **보낸 메일**(보낸 아이콘, 오른쪽에 본문 보기) 머리 줄 · 제목 · 그 **첨부** · 회신 진행률 순서이고(첨부는 회신 현황 위 — 2026-10-17 사용자 지정), 그 다음 **수신처별 회신**, **받은 회신**(받은 아이콘)이다(2026-10-16 사용자 지정). 제목 아래 보낸 날·받는 사람·참조·Outlook에서 열기는 접혀 있고, 접힌 줄에 보낸 시각과 받는 사람·참조 수만 보인다.
- 자문 메일은 **수신처별 회신 · 자문 서류**에서 위원별로 두 줄씩 표시한다. 첫 줄에는 수신처와 회신 상태, 둘째 줄에는 서류 수신 건수와 회신 처리 버튼이 있다. **자문 서류**를 펼치면 전체 주소와 항목별 수신 상태를 볼 수 있다. **완료로 표시**는 회신 상태만 바꾼다.
  자문 위원의 상태 칸은 회신이 와도 서류 검사로 모두 수신이어야 `완료` 이고, 그 전에는 `검사 중`·`검사 전`·`확인 필요`·`서류 부족`·`검사 실패` 다(2026-12-16 사용자 지정: "수신만 했는데 완료라고 하면 안되지.. 검사하고 확인해야지" — `consult.js` `consultStates`). 손으로 `완료로 표시` 한 곳은 그대로 `완료`. 목록의 위원 줄·상세 머리의 진행 중/완료·요약 글도 같은 기준이다.
  자문 카드에서 위원의 성명·소속을 찾으면(`consultBundle.expert` — 받는 주소로) 주소 대신 **성명(소속)** 을 먼저 쓰고 주소는 그 옆(목록은 줄의 title)에 둔다.
- **받을 곳 줄 머리의 메일 아이콘**(2026-12-18 사용자 지정: "메일 바로 가기 가ㅣ능도 추가해주고" · "메일 확인하기를 메일 아이콘으로 상단에 있으면 좋겠다는 거야") — 수신처별 회신(자문이면 위원 블록)의
  머리 줄(이름·주소·날짜) 오른쪽 끝, 상태 배지 옆에 메일 아이콘 단추가 있고, 누르면(Tab·Enter 로도) 그 곳의 메일을 Outlook 에서 새 탭으로 연다(`panel.js` `placeMail`·`mailIcon`).
  여는 것은 그 곳의 받은 회신 중 **가장 최근 것**(메일 보안 알림·자동 회신·배달 실패·후보는 회신이 아니다 — 여러 통이면 title 에 "회신 n통 중 가장 최근 것", 다른 회신은 받은 회신 카드에서),
  회신이 없으면 **그 곳에 보낸 메일** 중 가장 최근 것(이 메일 — 보낸 뒤에 더한 받을 곳은 빼고 — 과 그 주소에 보낸 더한 메일). 둘 다 Outlook 링크가 없으면 아이콘을 두지 않는다.
  aria-label·title 이 무엇을 여는지 말한다("Outlook에서 백준식(HD한국조선해양)의 회신 열기" · "…에게 보낸 메일 열기"). 가장 최근 회신에 링크가 없으면 링크가 있는 가장 최근 회신을("Outlook 링크가 있는 가장 최근 것"),
  회신은 왔는데 모두 링크가 없으면 보낸 메일을 열며 "받은 회신 n통에 Outlook 링크가 없어 보낸 메일을 엽니다" 라고 말한다("아직 받은 회신이 없습니다" 는 정말 회신이 없을 때만).
  아이콘은 상세의 받을 곳 머리에만 둔다 — 목록의 위원 줄(이름 | 상태 | 서류 n/m, 이미 좁다)과 상세 맨 위(보낸 메일의 `Outlook에서 열기` 는 2026-10-16 사용자 지정으로 접힌 칸에 있다)에는 두지 않는다.
  회신이 여러 통이어도 고르게 하지 않고 가장 최근 것 하나를 바로 연다(다른 회신은 받은 회신 카드의 줄마다). 이 넷은 fable·astra 와 정함(2026-12-18).
- **목록 카드에서 받을 곳마다 지금 상태가 글자로** 보인다(2026-12-17 사용자 지정: "전체 수신현황을 볼 수 있으면 좋겠는대 … 최정환은 인증 필요 인데 다른거 왔는지는 알 수가 없네"). 색만으로 가르지 않는다.
  - 자문 메일(위원별 묶음·한 통짜리 모두)은 위원마다 한 줄 — **이름(소속) | 상태 | 서류 n/m**(그 위원이 맡은 서류 중 받은 수, 합이 `자문 서류 n/m`). 묶음 카드는 줄을 누르면 그 위원의 메일 상세.
    칩에 셋을 다 넣으면 사이드 패널 폭에서 한 줄에 하나씩 들쭉날쭉해져 열 맞춘 줄로 했다(fable·astra 와 정함). 카드의 완료·지우기는 줄 아래에 선다.
  - 일반 메일은 받을 곳 칩 **이름 · 상태**(이름만 줄이고 상태는 늘 보인다).
  - 상태 글자는 상세의 상태 칸과 같다(`panel.js` `keyViews` 하나로 그린다). 메일 보안에 붙잡힌 곳은 `인증`, 붙잡힌 것이 배달 실패 통지면 `배달 실패` 이고, 그 뒤에 밑바탕 상태를 붙인다 —
    `인증 · 기다림`(그 밖에 센 회신이 없음) · `인증 · 서류 부족`(회신은 왔고 서류가 모자람). 인증 알림 한 통이 그 위원의 다른 회신·서류 상태를 가리지 않게.
  - **`인증`(배달 실패) 글자를 누르면 Outlook 에서 그 알림 메일**(2026-12-18 사용자 지정: "인증이 필요한 경우 outlook 열기 기능을 넣어줘 뱃지에") — 위원 줄(묶음·한 통짜리)과 칩에서 알림 메일 링크가
    있으면 그 글자만 노란 점선 테두리의 단추(`panel.js` `stateMarkup` — 상세 배지와 같은 메일·같은 안내 title·aria-label, `data-act="web"` → `openUrl`)이고 뒤의 `· 기다림` 은 글자다. 누르면 줄·카드는
    열리지 않는다. 링크가 없는 인증과 다른 상태는 누를 수 없는 글자.
  - 그래서 줄·카드는 **단추가 아니다**(단추 안에 단추를 둘 수 없고, 배지를 줄 단추의 형제로 빼면 상태 열에 맞출 수 없다 — 제목 단추가 카드를 덮고 배지만 올리는 꼴은 CSS 가 깨지기 쉬워, fable·astra 와 이 꼴로 정함): 한 통짜리 카드는 **제목**이 상세를 여는 단추이고, 묶음 카드의 위원 줄은 **이름**이
    그 위원의 메일을 여는 단추다(Tab·Enter, 초점 테두리는 카드·줄에). 카드·줄의 다른 곳을 눌러도 지금처럼 상세가 열린다(목록의 클릭 위임 — `.mt-item[data-id]`·`[data-open]`).
    상세에서 돌아오면 연 곳의 제목·이름 단추에 초점이 돌아온다.
  - 머리 숫자는 무엇의 수인지 붙인다: 배지 `위원 n/m 회신`(자문 — 회신한 위원 수, 상세 머리도 같은 글자. 일반 메일은 `n/m`), 둘째 줄 `회신 n통`(받은 회신 메일 수 — 메일 보안 알림은 빼고).
- 첨부는 파일 아이콘·전체 이름·용량·내려받기로 구분한다. 회신 카드의 칩은 종류(회신·후보·자동 회신·배달 실패·대상 아님) 옆에 **확인 상태**(확인 필요 · 수락 · 거부)가 서고,
  저절로 센 것은 **집계됨**. 단추 **수락**(센다 — 받을 곳 완료)·**거부**(세지 않는다 — 받을 곳은 다시 기다림, 병합 칸에서는 잠긴 줄)는 지금 상태가 아닌 쪽만 보인다.
  머리의 요약과 목록의 메일 줄에 **확인 필요 n** 이 선다(닫은 메일은 빼고). 메일 보안이 붙잡아 둔 회신(아래 규칙 8)은 회신 카드가 아니다 — 받은 회신 맨 위에
  **보안 인증 필요** 알림 한 줄(누가 · 언제 · `Outlook에서 열기` — 알림 메일을 연다, 거기서 `[수신]`)로만 서고, 받은 회신 수·확인 필요에 들지 않으며, 받을 곳 줄은 `기다림` 대신 **인증**(배지 자체가 단추 — 누르면, Tab·Enter 로도, Outlook 에서 그 알림 메일을 새 탭으로 바로 연다. 2026-12-17 부터 줄의 `알림 열기` 단추 대신, 칸의 title 첫 줄이 "누르면 … 엽니다 — 거기서 [수신]". 배달 실패 통지면 상태 칸이 `배달 실패` 이고 누르면 그 통지 메일 — 2026-12-17 부터 따로 있던 칩 대신, 뒤에 `· 기다림`/`· 서류 부족`. 알림 메일 링크가 없으면 누를 수 없는 글자, 다른 상태도 글자),
  머리 요약과 목록 줄에 **보안 인증 필요 n**(2026-12-16 사용자 지정: "일단 보완메일은 인증 필요하다는 알림 정도만 주면 좋을듯 해"). 원 메일이 이어지면 알림은 사라진다(`block.js` `heldOpen`).
  요약.txt 와 `메일ID.json`(`via: "block"`)에는 기록으로 남는다.
- **본문·첨부 모두 받기**로 ZIP을 저장한다 — 맨 위에 `요약.txt` 와 **`메일ID.json`**(보낸 메일·회신마다 `messageId`·`conversationId`·`webLink` 와 첨부마다 `attachmentId`,
  ZIP 안의 경로 `body`·`file`(없으면 null — 큰 첨부·파일 아닌 첨부), `mcpUrl` 과 다시 받을 도구 `howTo`), 메일마다 폴더(`00_보낸 메일`, `01_도메인_날짜` …)에 `본문.txt`(머리에
  제목·보낸 사람·날짜·**메일 ID**·첨부마다 **첨부 ID**)와 첨부 바이트. 2026-10-15 사용자 지정 "메일 수신후 다운로드 받을 때 … 내용이나 첨부 파일 다운받을 수 있는 id도 같이 다운받게" —
  ID 는 `mail_query_if_emaidID`(본문)·`mail_attachment_meta`(첨부 목록)·`mail_attachment_download`(`{message_id, attachment_id}`)에 그대로 넣는 값이다.
  **완료**는 회신 현황(진행률) 줄 오른쪽에 바로 보인다(2026-10-15 사용자 지정 "종료 기능이 없네"로 둔 추적 끝내기를 2026-12-16 사용자 지정 "'완료' 하면 다운받고 생성한 모든 파일을
  삭제하도록 해줘" 로 바꿈). 한 번 더 눌러 확인하면(`미완료 n곳`도 말한다) `panel.js complete` 가 ① 이어진 자문 카드의 파일(`deps.clearConsultFiles` = `gongmunpanel.js`) ② 다운로드 폴더에 저장한
  파일(`defaultRemoveDownloads` — 항목의 `downloads` 에 적어 둔 id 가운데 이 확장이 그때 받은 것만) ③ 금고의 본문·첨부(`sync.complete`) ④ 합본(`consultview.js forget`)을 지우고 추적을 끝낸다.
  위원별로 보낸 묶음은 목록 카드의 **완료**로 한 번에 한다. 회신·서류 확인 기록과 첨부 이름(`gone` — `지움`)은 남고 Outlook 메일은 건드리지 않는다. 서류 검사로 저절로 완료가 될 때는 지우지 않는다.
  자문 카드는 위원 주소와 맡은 문건이 모두 같은 카드가 **하나**일 때만, 같은 카드의 다른 메일이 남지 않았을 때만 비운다(`src/gmmail.js sameAssignments`). 카드가 작업 중이면 아무것도 지우지 않는다.
  남는 것: `서버에 저장`한 파일, 새 탭의 PDF 보기에서 직접 저장한 파일, 이 기능 전에 내려받은 파일. 끝낸 메일은 새로고침에서 회신을 찾지 않으며, 같은 자리의 **다시 추적**으로 되돌린다(지운 파일은 돌아오지 않는다). **등록 지우기**는 상세 맨 아래 ZIP 단추 밑에 바로 보이고(접힌 "추적 관리" 는 없앴다 — 같은 날
  "등록한 메일을 취소하는 기능이 안보임"), 목록에서도 줄마다 오른쪽 아래 **지우기**로 지운다. 어느 쪽이든 두 번 눌러 확인한다(한 번 누르면 "한 번 더 누르면 지웁니다").
- **선택 등록 뒤에는 새 항목이 화면에서 보인다**(2026-12-17 사용자 지정: "메일을 등록 했는데 무슨 반응이 없네"). 모두 되면 등록 칸을 닫고 — 한 건이면 그 메일 상세를 열어 자문이 아니면 **받을 것 정하기**를 펼치고 Claude 제안을 곧바로 한 번 받으며(다시 열 때는 사람이 누른다),
  여러 건이면 목록에서 새 카드를 `새로 등록` 칩과 테두리로 잠깐(8초) 강조하고 첫 카드로 옮긴다(fable·astra 와 정함). 알림 줄은 `등록했습니다: 제목(외 n건)` 뒤에 등록 뒤 새로고침 결과를 잇는다(`refresh` 의 `lead`).
  건너뛰거나 실패한 메일이 있으면 등록 칸을 열어 둔 채 줄마다 `방금 등록됨`·`건너뜀 · 이미 등록된 메일`·`등록 실패` 와 까닭 한 줄(`sync.register` 의 `failed`)을 보이고, 실패한 줄은 다시 고를 수 있다. 된 것은 목록에서 강조만.
- 상세 진입·목록 복귀 시 키보드 포커스를 옮기며 본문 접기 버튼과 진행률에는 접근성 정보를 붙인다. 스타일은 `panel.css`의 `.mail` 범위에 둔다.

## 받을 것 — 일반 메일에서 회신으로 받을 파일·확인할 내용

2026-12-17 사용자 지정: "메일을 선택하고 메일을 읽고 받아야 하는 파일과 내용과 어떤 내용을 수신시 … 수신내용을 확인해야 하는 UI가 없는거 같아" · "자문인 경우 자문에서 그 내용을 지정해서 여기 메일 회신 추적으로 보내는 거라 보면될거 같아".
상세의 첫 카드(보낸 메일) 아래 **받을 것** 칸(`askview.js`)이다.

- **정하기** — 자문이 아닌 메일은 `받을 것 정하기`(정했으면 `고치기`)로 편다. 보낸 메일 본문(금고 — 글자로만)과 첨부 이름을 보며 줄마다 **종류**(파일 · 내용) · **이름**(예: 사업자등록증 사본 · 참석 여부) · **받으면 확인할 것**(없으면 비움)을 적는다.
  `Claude 제안` 은 보낸 메일의 제목·본문(인용한 원문은 떼고 메일 주소·여섯 자리 넘는 번호는 가림 — 날짜 꼴은 남김, 앞 6000자)·첨부 이름만 로컬 Claude CLI 로 보내(`input.yaml mailAsk`) 목록을 받는다.
  손으로 적은 뒤에 제안이 오면 덮지 않고 없는 것만 더한다. 요청이 없는 메일이면 빈 목록(`취소` 하면 회신만 센다). Claude 가 없거나 실패하면 까닭을 적고 빈 줄 하나에서 손으로 적는다.
  `저장` 하면 `sync.saveAsks`(빈 목록이면 받을 것을 지운다). 받을 곳마다 같은 목록이다(fable·astra 와 정함 — 사람마다 다르게는 3/3 작업 뒤에).
- **세기** — 받을 곳마다 줄(`asks.js askPeople`): 회신 전은 `회신 대기`, 회신이 왔는데 첨부가 없으면 파일은 `미수신`, 나머지는 `검사 전`. 수신처별 회신 표의 그 곳 줄에 `받을 것 n/m` 접힘(손볼 줄이 있으면 펼쳐 둠),
  목록 카드에 `받을 것 n/m`, 받을 곳 칩에 `이름 · 상태 · n/m`. 회신이 온 곳의 상태 칸은 자문 서류와 같은 판정(`consult.js stageOf`) — 다 받아야 `완료`, 그 전에는 `검사 전`·`검사 중`·`확인 필요`·`받을 것 부족`·`검사 실패`.
  메일의 완료는 받을 곳 모두가 받을 것을 다 받았거나 손으로 `완료로 표시` 했을 때다. 받을 것을 정한 메일은 받을 곳이 다 회신해도 `완료`(추적 끝내기)를 누를 때까지 새로고침이 계속 본다(`model.js sinceOf`·`sync.js` — 파일을 나중에 따로 보낸다).
- **확인** — 회신이 오면 저절로(자문 서류처럼, 같은 회신으로는 한 번) 받을 곳마다 `checkAsks`: 회신 본문(인용 뗌·가림, 앞 4000자)을 id 1, 첨부마다 이름과 이 PC 에서 읽은 글 앞 800자(docx·hwpx·pptx·xlsx 의 글, PDF·그림은 `readConsultText`, txt·csv, ZIP 은 한 겹)를 id 2~ 로
  Claude CLI(`input.yaml mailReceipt`)에 보내 항목마다 received·missing·review 와 근거 번호만 받는다. 이 PC 에서 다시 거른다 — 받음은 근거가 있어야(파일은 첨부, 내용은 본문이나 첨부), 근거가 글을 읽지 못한 첨부면 `판독 불가`,
  본문이 잘렸거나 읽지 못한 첨부가 있으면 미수신 대신 `확인 필요`. 첨부가 없으면 파일 항목은 이 PC 에서 `미수신` 으로 정하고, 물을 것이 없으면 Claude 를 부르지 않는다. 결과는 `asks.review`(그때의 목록·회신·첨부 stamp 가 같을 때만 보인다).
  `Claude로 회신 확인`·`이 곳만 확인` 은 다시 확인할 때. Claude CLI 는 자문 서류 확인과 차례를 같이 쓴다(`lock`).
- **사람 표시** — 줄마다 `받음`·`안 옴`(`sync.markAsk` → `asks.marks`, 다시 확인해도 그대로 · `수동` 표시), `되돌리기` 로 풀어 확인 결과대로. 목록에서 지운 항목의 표시는 저장할 때 지운다.
- **자문 메일** — 이 화면을 거치지 않는다. 같은 자리(`받을 것 · 자문에서 정함`)에 위원마다 맡은 자문의견서와 공통 서류(신분증 사본·통장 사본·개인정보 이용 동의서·이력서)를 보기로만 보이고 "고치는 곳은 자문 카드" 라고 적는다. `sync.saveAsks` 도 자문 메일은 받지 않는다.
- 보내는 글은 CLI 만(API 키 길은 쓰지 않는다 — `src/mailasks.js` 가 `via !== 'cli'` 면 버림), 다리는 도구 없는 단일 호출로 부르고 입력·결과·오류 원문을 호출 기록에 남기지 않는다(`native/host.mjs PRIVATE_TASKS` — `consultReceipt` 와 같은 취급). 모델의 글은 제안(사람이 고쳐 저장)만 장부에 들고, 판정은 상태와 근거 번호만.

## 메일 더하기 · 고치기 — 추적 중인 항목에 뒤에 보낸 메일을 더하고 받을 곳을 고친다

2026-12-17 사용자 지정: "메일 추가 및 수정할 수 있는 기능도 안보이고"(같은 자문의 뒤따른 메일 "자문 일자 정정 안내"(한 위원에게 보냄)를 붙일 길이 없어 보낸 메일 등록으로 따로 등록한 캡처) ·
"자문인 경우 자문에서 그 내용을 지정해서 여기 메일 회신 추적으로 보내는 거라 보면될거 같아". 정한 것은 fable·astra 와 협의(둘 다 같은 답): 메일 더하기 = 뒤따른 메일을 항목에 더하기,
묶음 카드는 받는 사람에 든 위원의 메일에만, 받을 곳이 아닌 받는 사람은 세우지 않음, 주소 고치기는 그 줄에서 바꾸기, 더한 메일은 뗄 수 있음.

- **단추** — 목록 카드(한 통짜리·자문 묶음) 아래 띠에 `메일 더하기` · `고치기` · (`완료`) · `지우기`, 상세는 제목 옆 아이콘 둘(메일 더하기 · 고치기). 완료해 파일을 지운 메일에는 없다.
  받을 곳 표 아래 칸의 단추는 `받을 곳 추가`(받는 사람 하나를 받을 곳으로 — 메일 더하기와 헷갈리지 않게 이름을 바꿈).
- **메일 더하기**(`panel.js openAttach` → `sync.addMail`) — 보낸 메일 등록 칸을 같은 자리에서 `메일 더하기 — 제목` 으로 다시 쓴다(같은 목록·검색·기간). 그 항목의 원 메일보다 뒤에 보낸 것만 보이고,
  받는 사람이 받을 곳과 겹치거나 제목이 닿는 것(머리표 뗀 제목이 같거나 품음 · 맨 앞 `[머리표]`가 같음 — `match.js relatedOf`)이 `관련` 칩과 함께 위로 선다.
  더한 메일은 항목의 `followups` 에 남고(상세의 보낸 메일 카드 아래 **더한 메일** — 보낸 때 · 받는 사람 · 첨부 수 · Outlook에서 열기 · `떼기`), 본문·첨부는 등록처럼 받아 그 항목의 금고에 둔다.
  그 메일에 온 회신도 이 항목의 받을 곳으로 센다 — 점수는 원 메일과 더한 메일마다 따로 매겨 가장 높은 것(`match.js headsOf`·`scoreOf`), 더한 메일의 대화 id·제목 점수는 **그 메일을 보낸 뒤**에 받은 것에만 준다.
  더한 뒤 곧바로 한 번 새로고침하고, 항목의 `synced` 를 풀어 원 메일을 보낸 때부터 다시 훑는다. 메일 보안 알림도 더한 메일의 제목과 닿으면 본문을 받아 본다(`block.js mayMatch`).
  - **따로 등록된 메일**이면(캡처의 정정 안내) `따로 등록됨 · 옮깁니다` — 그 등록의 회신(수락·거부 그대로, 받을 곳에 없는 사람의 것은 대상 아님)·본문·첨부를 이 항목으로 옮기고 따로 등록된 항목과 그 금고는 지운다.
    자문으로 등록된 메일·이미 다른 항목에 더한 메일은 고를 수 없다. 더한 메일은 보낸 메일 등록에서 `다른 항목에 더함` 으로 잠기고 `sync.register` 도 건너뛴다.
  - **위원별 자문 묶음 카드**에서 누르면 묶음의 위원별 메일 모두가 대상이고, 고른 메일의 받는 사람(제외하지 않은 받을 곳 주소)에 든 위원의 메일에만 더한다 — 한 위원에게 간 정정 안내면 그 위원 것만,
    여럿에게 간 독촉이면 위원마다. 받는 사람에 위원이 없으면 `건너뜀 · 받는 사람에 이 자문의 위원이 없습니다`. 위원 한 사람의 상세에서 누르면 그 위원 것에만.
  - **받을 곳이 아닌 받는 사람**은 받을 곳으로 세우지 않고(그 사람의 답은 대상 아님으로 저장만) 알림 줄에 `받을 곳이 아닌 받는 사람 n명은 세지 않습니다` 로 알린다 — 기다려야 하면 `받을 곳 추가`(그때 와 있던 답을 소급해 잇는다).
  - **떼기**(두 번 눌러 확인)는 더한 메일 목록에서만 뺀다 — 이미 이어진 회신은 이 항목에 남고, 옮겨 온 따로 등록은 되살리지 않는다.
- **고치기**(`panel.js openEdit` → `sync.editExpect`) — 받을 곳마다 이름 | 주소 칸(도메인 줄은 주소마다 칸), 바꾼 칸만 저장한다. 묶음 카드에서 열면 위원마다 한 줄, 한 통짜리면 상세를 열고 `받을 곳 추가` 칸도 둔다.
  - **주소**는 그 줄에서 바꾼다(지금까지는 `제외` + `추가` 두 번 — `match.js editExpect`): 주소 줄은 키가 `addr:새 주소`, 도메인 줄은 같은 회사 주소면 키 그대로 주소만, 다른 도메인이면 그 도메인 키(주소가 여럿인 줄은 그 주소만 새 줄로).
    옛 주소는 `fixedFrom` 으로 남아 줄에 `고침` 칩과 `고침 전 …` 으로 보이고, 고친 때(`addedAt`) 전의 반송은 새 주소의 것이 아니다. 키가 바뀌면 손으로 정한 상태·제외를 풀어 다시 기다리고, 옛 주소의 메일 보안 알림·배달 실패는 그 줄에서 떼며,
    사람의 회신과 받을 곳 키로 적은 기록(받을 것의 판정·사람 표시, 자문 서류 확인의 위원 주소)은 새 줄로 옮긴다. 고친 주소에서 대상 아님으로 와 있던 답은 잇고, 저장 뒤 곧바로 새로고침해 그 주소의 회신을 그 줄에 잇는다.
    자문이면 고친 주소가 옛 주소의 문건을 잇고(받는 사람 `to` 에 넣되 더한 때로 실제로 보낸 주소와 가른다), 자문 카드와 이을 때는 옛 주소를 제외한 것으로 본다(`consult.js liveAssignments`), 위원 성명은 고침 전 주소로도 찾는다.
    주소 꼴이 아니거나 같은 메일의 다른 받을 곳에 있는 주소는 저장하지 않는다.
  - **이름**을 바꾸면 `named` — 자문 카드에서 찾은 성명보다 먼저 보인다. 비우면 받는 사람 이름·주소로 되돌린다.
  - **받을 것** — 일반 메일은 `받을 것 고치기` 가 상세의 받을 것 칸(위 **받을 것**)을 다시 연다. 자문 메일은 "받을 서류는 자문(공문 탭의 자문 카드)에서 고칩니다" 로 안내만 한다(메일 탭에서 고치지 않는다).
- 메일을 새로 보내거나 다시 보내지 않는다(이미 보낸 메일을 더할 뿐). 활동 로그에는 수(더함·옮김·건너뜀·고친 곳)와 메일 id 만 남기고 주소는 남기지 않는다.

## MCP 도구와 서버 소스에서 확인한 것 (2026-10-15, `E:\dev\KR_MS365_mcp` 읽기만)

| 쓰임 | 도구 | 보내는 것 |
|---|---|---|
| 보낸 메일 목록 | `mail_query_url` | `url: …/me/mailFolders/sentitems/messages?`, `filter_params.received_date_from/to`, `top: 100` |
| 상세(받는 사람·참조·대화 id·본문) | `mail_query_if_emaidID` | `message_ids`(50개씩) |
| 본문 + 첨부 목록 | `mail_attachment_meta` | `message_ids`(50개씩) |
| 첨부 바이트(인라인) | `mail_attachment_download` | 메일 id 목록(10개씩) + `save_file:false, include_body:false, convert_to_txt:false, skip_duplicates:false` |
| 큰 첨부(서버에 저장) | `mail_attachment_download` | `[{message_id, attachment_id}]` + `save_file:true, storage_type:'local', save_directory:'downloads/mailtrack'` |
| 받은 메일(갱신) | `test_handler` | `filter_params{received_date_from, is_draft:false}`, `client_filter.exclude_from_address:[나]`, `select_params`, `top: 500` |
| 받은 메일(대체) | `mail_fetch_filter` | 같은 거르기, `exclude_params` — **최대 50건**(top 이 노출되지 않음) |

- **`mail_query_url` 은 subject 를 주지 않는다** — 서버가 `$select` 를 internal 고정 5필드(id·createdDateTime·receivedDateTime·bodyPreview·from)로 박는다. 그래서 등록 대화의
  목록은 같은 세션에서 `mail_query_if_emaidID` 를 한 번 더 불러 제목(과 받는 사람·참조)을 채운다(서버가 subject 를 주게 되면 그 부름은 저절로 빠진다).
- **`attachment_contents` 에는 첨부 id 가 없다**(메일 id·`original_name` 뿐, 인라인 그림도 섞여 온다) → 첨부 목록과 **메일 id + 이름**(같은 이름은 Graph 차례)으로 짝지어 붙인다.
- **큰 파일은 인라인으로 오지 않는다**(`$expand=attachments` 가 contentBytes 를 안 준 것은 서버가 조용히 건너뜀) → `missing` 으로 표시하고 화면의 `서버에 저장`(첨부 id 쌍 경로 —
  `save_file` 과 상관없이 늘 서버 PC 디스크에 저장하고 `file_path` 만 돌려줌)으로 받는다. 등록·갱신 결과에는 **주의(warnings)** 로 알린다(오류 아님).
- **`test_handler` 는 `user_email` 을 버린다**(spec 에 없는 인자) → 받은 메일은 늘 서버 기본 사용자(auth.db)의 것. 패널 설정 → 연결의 `내 메일 주소` 는 다른 도구에만 실린다.
- **block@krs.co.kr 은 걸러지지 않는다** — 서버 spec 의 기본 제외(`exclude_from_address` 에 block@krs.co.kr)는 `mail_list_period` 에만 있고 `test_handler`·`mail_fetch_filter` 는
  그대로 준다(서버 `spec/spec_도구정의.md` 2026-10-16). 그래서 알림은 갱신의 받은 메일에 이미 들어 있고, 원 메일을 읽으려고 그 알림의 본문만 `mail_attachment_meta` 로 더 받는다.
- `test_handler`·`mail_fetch_filter` 는 `/users/{me}/messages` = **모든 폴더**(보낸 편지함·임시보관함 포함)를 읽는다 → 임시보관·나를 서버와 어댑터 양쪽에서 거른다.
- 인증이 풀리면 `{status:'auth_required', auth_url}`(목록 조회) 또는 "access token"·"토큰 획득 실패"·`no_authenticated_user`(상세·첨부) — `describe` 가 모두 `kind:'auth'` 로 모으고, `auth_url` 이 있으면 머리의 `열기` 가 로그인 창을 연다.
- 서버는 `http://localhost:5001/mcp`(Streamable HTTP, CORS 없음) — manifest `host_permissions` 의 `http://localhost:5001/*` 로 부른다. MCP 주소(패널 설정 → 연결)는 localhost·127.0.0.1 만 받는다.

## 자문 메일 자동 등록과 서류 확인

공문 탭이 자문 메일 발송에 성공하면 `registerConsult`에 발송 직전 시각, 제목, 받는 사람 목록과 위원별 담당 문건을 전달한다. 발송 API가 보낸 메일 ID를 주지 않으므로 `pendingConsults`에 먼저 저장한다.
보낸 편지함에서 발송 직전 5초부터 발송 성공 후 60초까지의 메일을 대상으로 제목과 실제 To 주소 집합을 대조한다. 한 건으로 좁혀지면 기존 등록 경로로 본문과 첨부를 받고 `item.consult.assignments`를 저장한다.
보낸 편지함에 아직 없으면 1초 뒤 한 번 더 찾는다. 대기 중이면 새로고침이나 메일 탭을 열 때 다시 조회한다(자동 갱신을 끈 경우 새로고침만). 중복 후보는 **메일 등록**에서 직접 한 건을 선택한다. 등록 대기를 취소해도 보낸 메일은 유지된다.

Outlook에서 직접 보낸 뒤 **메일 보내기 완료**를 누르면 `registerConsult`가 **메일 설정 → 보낸 메일 기간** 안의 최근 100건에서 제목과 받는 사람 전체가 일치하는 메일을 찾는다.
한 건이 확인되면 실제 발송 시각과 메일 ID로 등록한다. 이미 등록된 메일은 그대로 두고, 등록 대기 중인 메일은 발송 당시의 배정을 사용한다.
일치하는 메일이 없으면 1초 뒤 한 번 더 조회한다. 그래도 찾지 못하거나 여러 건이면 새 대기 요청을 만들지 않는다.

공문 탭 메일의 **위원별로**(2026-12-15 사용자 지정: "이거 자문위원별로 따로따로 메일 보낼 수 있게 해줘" · "메일 수신대기는... 알아서 잘 처리해주고")는 위원마다 한 통을 보내고
`registerConsult`도 한 통마다 부르되 같은 `batch`(한 번 누름의 묶음 표시 — `model.js` `batchOf` 꼴만)를 준다. 대기 요청과 `item.consult.batch`에 남고 **회신 잇기에는 쓰지 않는다** —
메일마다 받는 사람이 달라 위 대조(제목 + To 주소 집합)와 회신 연결(자문은 보낸 주소 키만)이 위원별 메일을 저절로 가른다. 목록은 같은 `batch`의 메일을 카드 한 장으로 묶는다(`panel.js` `batchCard`):
배지(`위원 n/m 회신`)·회신 n통·확인 필요·자문 서류는 메일마다의 합이고, 위원 줄(이름 | 상태 | 서류 n/m — 위 **메일 화면**)을 누르면 그 위원의 메일 상세가 열린다(이름이 단추, `인증` 글자는 알림 메일). 카드의 지우기는 묶음의 등록을 모두 지우고(두 번 눌러 확인), 머리의 진행 중·완료는 묶음을 하나로 센다.
등록 대기도 같은 `batch`는 한 줄(`위원별 n통`)이고 그 줄의 등록 취소는 묶음의 대기를 모두 취소한다.

자문은 외부 수신자도 주소별로 분리한다. 발신 주소가 일치하면서 대화나 원본 제목이 연결된 회신을 모은다. 한 사람이 여러 번 나눠 보낼 수 있으므로 **추적 끝내기** 전까지 갱신 대상이다.
회신 상태와 서류 상태는 별도다. 목록은 제외하지 않은 위원의 회신과 서류가 모두 채워져야 완료로 표시한다. 서류 확인 시 자동 회신, 배달 실패, 보안 알림, 거부한 답, 미연결 후보, 인라인 그림과 발송 양식은 제외한다.
발송 때 배정한 문건마다 의견서 한 부와 위원마다 신분증 사본·통장 사본·개인정보 이용 동의서·이력서를 확인한다. 배정 정보가 없을 때만 자문 네 건으로 가정한다.

회신 첨부가 들어오면 **바로** 위원별로 검사한다(2026-12-16 사용자 지정: "검사는 수신하면 바로 진행하도록 해줘") — 패널이 그릴 때마다 `consultview.js` 의 `auto` 가 첨부가 있는데 결과가 없는 위원(새 회신·거부로 stamp 가 바뀐 위원 포함)을 찾아 한 메일씩 차례로 검사한다. 닫은 메일은 건너뛰고, 같은 회신(stamp)은 이 패널이 열려 있는 동안 저절로는 한 번만 검사한다(실패해도 되풀이하지 않고 `검사 실패` 로 둔다). **Claude로 서류 확인**·**이 위원만 확인**은 다시 검사할 때 쓴다. DOCX·HWPX·TXT·PDF·사진 및 ZIP 안의 서류를 로컬에서 읽는다. 위원당 24개 문서와 두 단계 ZIP, 누적 해제 용량 48 MiB가 한도다.
자문의견서는 **서명 유무·작성일·평가 점수(모든 문항 응답)** 세 가지만 이 PC에서 본다(2026-12-16 사용자 지정: "서명유무, 날짜, 평가 점수만 확인해줘") —
DOCX는 점수 선택 칸과 이름표(`작성일`·`서명`) 바로 오른쪽 칸(서명은 글자나 그린 그림)을, PDF는 응답 문구와 작성일을 글에서 읽는다. PDF는 그린 서명이 글자로 나오지 않아 `서명 확인 불가` 다.
문서 속성의 제목이 배정 건과 맞는 의견서는 Claude 의 답과 상관없이 셋이 다 있으면 수신, 아니면 확인 필요이고 빠진 것(`서명 없음`·`작성일 없음`·`미응답 n문항` …)을 파일 이름 뒤에 적는다.
같은 건이 DOCX·PDF로 함께 오면 셋이 다 확인되는 쪽을 쓴다. 제목으로 건을 알 수 없는 의견서만 Claude 가 짚은 파일을 같은 셋으로 본다. 지급 서류는 이름·번호 등 값 대신 기재 여부를 추린다.
파일 이름에 신분증 종류(신분증·주민등록증·면허증·여권·외국인등록증)와 `사본` 이 있는 PDF·그림은 글자를 읽지 못해도 신분증 수신이다(2026-12-16 사용자 지정: "파일이름에 사본이라고 써있으면 그냥 주민등록증으로 처리 하자").
바이트는 받았는데 글자를 읽지 못한 첨부(스캔 OCR 실패·지원하지 않는 형식)가 그 서류이면 `판독 불가` 다 — Claude 가 그 파일을 짚었거나, 근거가 없을 때 파일 이름(통장·동의서·이력서·건 제목)이 그 서류일 때. 위원 상태로는 확인 필요다. 원본 파일과 회신 본문은 모델에 전달하지 않는다. `consultReceipt`는 도구·세션 저장을 끈 CLI만 사용하고 입력·결과·오류 원문은 다리 로그에서 뺀다.
근거 문서가 없거나 판독하지 못한 서류는 수신 완료로 처리하지 않는다. 항목별 상태와 근거 파일명은 `item.consult.review`에 남기며, 새 회신·거부 등으로 검사한 자료가 달라지면 이전 결과 표시를 중단한다.

### 자문 서류 합본

위원 줄의 **자문 서류** 요약 줄 오른쪽 **합본 보기**는 그 위원의 회신 첨부를 두 PDF 로 합쳐 새 탭(브라우저의 PDF 보기)에 바로 연다(2026-12-16 사용자 지정: "여기서 바로 보기 했으면 좋겠음" · 2026-12-16 사용자 지정: "자문의견서1,2,3,4,5,... 를 하나의 파일로 그리고 전문가 의견서를 하나로병합해서.. 총 2개 파일로 양식읜 전문가자문의견서_김거똥_한양대, 그리고 전문가개인정보_김거화_한양대").
누르면 서류 목록은 펼치지 않고, 결과와 건너뛴 파일은 `#mtConsultMsg` 한 줄에 적는다. 만든 합본은 접힌 목록 밖 위원 줄(`.mt-bundle-files`)에 파일마다 **보기**(새 탭)·**받기**(그 이름으로 저장)로 남고, 같은 회신(stamp)이면 다시 눌러도 다시 만들지 않고 연다(패널을 닫으면 잊는다). 이 PC 에서만 읽고 만든다(Claude 에게 보내지 않는다).

- **가르기**(`consultbundle.js sortFiles`) — ZIP 은 두 겹까지 푼다. 서류 검사 결과(`checks[].name` — `evidence.js docLabel` 과 같은 셈)가 짚은 파일은 그 자리, 아니면 이름으로(`placeOf`: `[자문N]`·건 제목·`의견서` → 의견서, 이력서·동의서/개인정보·신분증류·통장/계좌 → 개인 서류). 같은 폴더·같은 이름(확장자만 다른) 파일은 한 서류(DOCX·PDF 짝).
- **차례** — 의견서는 배정 건 차례(모르면 `[자문N]` 번호, 이름), 개인 서류는 이력서 → 개인정보 동의서 → 신분증 사본 → 통장 사본(통합 HTML 의 첨부서류 차례, 여러 장이면 이름 차례).
- **형식은 언제나 PDF**(2026-12-16 사용자 지정: "최종은 PDF로 출력해서 주도록 해줘,") — 서류마다 PDF 가 있으면 PDF(통합본의 'Word + PDF'), 다음은 그림, 워드로만 온 서류(docx·doc·rtf·odt)는 이 PC 의 Word 로 PDF 로 바꿔(`deps.toPdf` = `src/wordpdf.js wordToPdf` → 다리 `stash` → `topdf`(`native/topdf.mjs` · `topdf.ps1`, 두 묶음 것을 Word 한 번으로) → `stashRead`(1MB 아래 조각) → `unstash`) 묶는다(`deps.buildPdf` = `src/pdf.js`). 바꾸지 못하면 워드 합본으로 대신하지 않고 까닭을 알린다.
- **이름** — `전문가자문의견서_성명_소속.pdf` · `전문가개인정보_성명_소속.pdf`. 성명·소속은 자문 카드의 위원(`deps.expert` = `src/consultreceipt.js consultExpert` — `gongmunDraft` 의 위원·자문 건 표를 받는 주소로), 소속은 기관 이름만(`○○대학교` → `○○대`, `shortOrg`). 카드에 없으면 받는 사람 이름까지만.
- 한글(hwp·hwpx)·엑셀·HEIC 는 합치지 못해 건너뛴 목록으로 알린다.
- Word 는 `topdf.ps1` 이 이 차례로 얻는다: ① 이미 열린 Word 를 빌림(그 사람의 문서는 건드리지 않고 Word 도 끄지 않음) ② 자동화로 띄움 — 문서 목록을 정말 돌려주는지까지 봄 ③ 보통 실행(`winword /q /n`, 최소화)하고 붙음. ②·③으로 띄운 Word 는 끝나면 닫는다. 2026-12-16 이 PC 실측: 자동화 길이 망가져 있다(셸·9333 크롬의 다리 `0x80080005`·`0x8000FFFF`, 사용자 크롬의 다리는 Word 를 얻었지만 `Documents` 가 null — "You cannot call a method on a null-valued expression"). 워드로 바꾸지 못하면 그 위원의 합본은 만들지 않고 까닭을 알린다.

## 받을 곳·회신·완료 규칙

1. **받을 곳(expectOf)** — **받는 사람(To)의 주소만** 소문자로 모으고 나·빈 주소를 뺀다. **참조(CC)는 받을 곳이 아니다**(2026-10-15 사용자 지정 "참조는 추적을 하지 않아.
   받는 사람 뿐이야." — 항목의 `cc` 에 남아 상세에 `(세지 않음)` 으로 보이기만 하고, 참조로만 받은 사람의 답은 같은 대화라도 키가 없어 "대상 아님"). 참조에서도 받을 곳을
   세우던 v1 장부는 읽을 때 To 의 받을 곳만 남기고(같은 회사 참조자 주소도 `addresses` 에서 뺀다, 지운 곳의 회신은 대상 아님) `v:2` 로 올린다 — To 를 모르는 항목은 그대로.
   도메인 ≠ 내 도메인이면 키 `foo.com`(같은 도메인 여러 명은 `addresses` 로 한 키).
   내 도메인이면 `ownByAddress`(기본 켬)일 때 **주소마다** `addr:x@krs.co.kr`, 끄면 도메인 키. 첫 등장 차례. 나(`book.me`)는 첫 등록 때 보낸 메일의 보낸 주소.
2. **분류(classify)** — 보낸 사람이 나 → `self`(버림). postmaster·mailer-daemon·no-reply·bounce·`MicrosoftExchange…` 또는 배달 실패 제목 → `ndr`. 자동 회신·부재 중·out of office 제목
   또는 `Auto-Submitted: auto-*` → `auto`. 나머지 `reply`.
3. **점수(scoreOf)** — **보낸 때보다 먼저 받은 메일은 무조건 0**(같은 대화라도 앞선 글이지 답이 아니다 — 내가 `Re:` 로 답한 메일을 등록하면 상대가 먼저 보낸 메일이 같은
   conversationId 로 잡혀 곧바로 완료가 됐다, 2026-10-15 실제 메일함 실측. 두 시각 다 Exchange 가 찍은 것이라 여유는 두지 않는다). 그 다음 3: conversationId 같음 또는
   In-Reply-To/References 에 보낸 메일의 internetMessageId. 2: 머리표(`RE:`·`FW:`·`회신:`·`[외부]`·`[EXTERNAL]` …, 국내 웹메일의 콜론 없는 `[RE]`·`[FW]` 도)를 뗀 제목이 같고 보낸 사람이 받을 곳에 있음.
   1: 받을 곳에 있고 나에게 왔고 제목에 보낸 제목이 들어 있음. 0: 버림. 더한 메일(`followups`)이 있으면 3·2·1 을 메일마다 그 메일을 보낸 때로 매겨 가장 높은 것(`headsOf`).
4. **잇기(matchAll)** — 메일 하나는 항목 하나에만(점수 높은 것, 같으면 그 전에 보낸 가장 늦은 항목). 이미 어느 항목에든 이은 id 는 건너뛴다(닫은 항목 것도).
   점수 ≥ 2 인 `reply` → 셈(`counted`, 받을 곳이 없으면 "대상 아님"), 점수 1 → `candidate`, `auto`·`ndr` → 저장만(사람이 `수락` 으로 바꿀 수 있다).
   새로 이어진 회신은 모두 `review: 'pending'`(확인 필요). 설정 `requireAccept` 를 켜면(`matchAll` 의 `autoCount:false`) 사람의 답도 세지 않고 수락을 기다린다.
   이은 메일은 다시 잇지 않으므로 갱신마다 장부의 후보를 지금 규칙으로 다시 견준다(`rescore`) — 점수 2 이상이 된 후보(사람이 손대지 않은 것)는 회신으로 올라 위와 같이 센다
   (2026-12-17: `[RE][원 제목]` 꼴 자문 회신이 후보로만 남아 위원이 기다림이었다).
5. **완료** — `expected` = 제외 아닌 받을 곳 수, `responded` = 그중 완료, `done = expected > 0 && responded === expected`. 센 회신의 키는 완료(누가·언제).
   손으로 정한 것(`완료로 표시`·`제외`)은 `manual` 이라 새로고침이 되돌리지 않는다 — `되돌리기`·`포함` 이 표시를 풀고 회신대로 다시 센다.
   **추가**(2026-12-16, `match.js addExpect`)는 주소 하나를 받을 곳으로 더한다 — 틀려서 반송된 주소는 제외로 남기고 맞는 주소로 기다릴 때. 항목의 `to` 에도 들어가고 더한 때 `addedAt` 이 실제로
   보낸 주소와 가른다(상세의 받는 사람에는 안 보이고, 그 전에 온 배달 실패는 이 주소의 것으로 보지 않는다). 자문이면 제외한 같은 도메인 위원의 문건(없으면 이 메일의 문건 모두)을 맡고, `synced` 를 풀어 다음 새로고침이 보낸 때부터 다시 찾는다.
   제외한 곳의 메일 보안 알림은 세지 않고(`block.js heldOpen`), 자문 카드와 이을 때도 제외한 위원은 보지 않는다(`consult.js liveAssignments`).
   **주소 고치기**(2026-12-17, `match.js editExpect`)는 제외+추가 대신 그 줄을 그 자리에서 새 주소로 바꾼다 — 위 **메일 더하기 · 고치기**.
   **수락/거부(setReview)** — 2026-10-15 사용자 지정 "받은거 accept 할지 거부할지". `accepted` 는 센다(키가 없으면 보낸 사람으로 찾고, 후보는 `reply` 로), `rejected` 는 세지 않되
   키는 남긴다(어디서 온 답이었는지) — 그 받을 곳의 유일한 센 회신이었으면 수동 아닌 받을 곳은 다시 `open`. 둘 다 `manual`·`reviewedAt`. 거부한 메일 id 는 이미 이은 것이라 다음 갱신이
   다시 잇지 않고, 그 사람이 다시 보내면 새 회신으로 선다. `연결`(linkReply)도 수락이다. `pending` 으로 되돌리는 길은 없다(수락↔거부로만 바꾼다).
6. **조회 창(sinceOf)** — 열린 항목(닫지 않고 완료 아님)의 보낸 때(이미 한 번 훑었으면 `syncedUntil`) 중 가장 이른 것 − 1시간, 단 `windowDays`(기본 90일)보다 앞으로는 가지 않는다.
   열린 항목이 없으면 조회하지 않는다. 잇기에는 닫지 않은 모든 항목을 준다(완료 뒤 온 회신도 붙게). 패널 머리의 공용 새로고침(`reload`)은 `force` — 완료 항목도 보낸 때부터 다시 훑는다.
   자문 메일과 받을 것을 정한 일반 메일은 받을 곳이 다 회신해도 닫을 때까지 훑는다(서류·파일을 나눠 보낸다).
7. **언제** — 새로고침 단추 · 탭을 열 때(마지막 갱신이 `autoRefreshMin`(10분)보다 오래됐고 서버가 살아 있고 열린 항목이 있으면) · 등록 직후 · 공용 새로고침. 백그라운드 알람은 없다.
8. **메일 보안이 붙잡은 회신(block.js)** — 2026-10-16 사용자 지정 "보낸 메일의 경우 block@krs.co.kr 로 수신한 메일까지 조회해서 회신 확인". 외부 메일 중 사내 메일 보안이 인증을
   기다리며 붙잡은 것은 받은 편지함에 오지 않고 block@krs.co.kr 이 **인증 요청 알림**을 보낸다 — 제목 `<원 제목> [인증 요청] 본 메일은 인증 요청 메일 입니다. [Certification request] …`
   (길면 잘림), 본문 표 `Mail Information`(Subject·From·To·Date)·`Sender Information`(Envelope From·Header From = 이름). 갱신은 받은 메일 중 이 주소의 알림(같은 주소의
   `[AntiSpam] 스팸 리포트` 는 빼고)에서 **꼬리를 뗀 제목이 닫지 않은 항목의 제목과 같거나 품거나 그 앞머리인 것만** 본문을 받아(광고·뉴스레터 알림까지 다 받지 않게) 원 보낸
   사람·제목·받는 사람으로 풀고 `via:'block'` 을 붙여 다른 메일과 같이 잇는다. 알림은 대화 id 가 새 것이라 **점수 2**(머리표 뗀 제목 같음 + 받을 곳의 사람)로 잇되 **세지 않는다** —
   본문 Date 는 시간대 없는 한국 시각이라 받은 때는 알림의 receivedAt(Exchange 시각)을 그대로 쓴다(3 의 보낸 때 비교도 그것으로). 알림 본문이 안 오면 첨부 목록처럼 이번 갱신을 접는다.
   사람이 알림의 `[수신]` 을 누르면 원 메일이 받은 편지함에 와 다음 갱신이 **따로** 잇고(본문·첨부와 함께) 그것이 센다. 같은 사람·같은 제목(머리표 뗀 것)의 원 메일이 알림보다 늦게
   이어지면 그 알림은 풀린 것이다(`heldOpen` — 원 메일 하나는 알림 하나만 푼다). 2026-12-16 사용자 지정("이건 왜 2건이지?" — 한 위원의 회신 한 통이 알림 카드와 원 메일 카드 둘로 보였다 ·
   "일단 보완메일은 인증 필요하다는 알림 정도만 주면 좋을듯 해"): 알림은 세지 않고(`normalizeReply` 가 `counted:false` 로, 옛 장부에서 알림으로 센 받을 곳은 읽을 때 회신대로 다시 맞춘다)
   수락·거부·연결도 받지 않는다 — 화면에는 **보안 인증 필요** 알림으로만. 보낸 사람을 메일 보안에 미리 등록하는 것은 하지 않는다.
   **자문 메일은 제목이 달라도 찾는다**(2026-12-16 사용자 지정: "인증안된 메일도 검색해서 확인해 주고 인증이 필요한건 인증이라고 표기해줘"): 자문 메일을 보낸 뒤에 온 알림은 모두 본문을 받아(`mayHold`)
   위원이 보낸 것이면 후보로, 위원 쪽 서버(같은 도메인이나 그 아래)의 배달 실패 통지면 그 위원의 `ndr` 로 잇는다(`heldKeyOf` — 같은 도메인 위원이 둘이면 잇지 않는다). `[수신]` 으로 온 원 메일도
   제목이 다르면 후보로 이어져 알림이 풀리고, 세는 것은 사람이 `연결` 할 때다. 같은 위원의 다른 자문 메일에 이어진 알림도 이 메일을 보낸 뒤에 온 것이면 이 메일의 줄에 **인증** 으로 보인다(`panel.js` `heldByKey`).
   이 찾기 전에 훑은 자문은 다음 갱신이 보낸 때부터 한 번 더 훑는다(항목의 `heldScan`).

## 저장

- **장부** `chrome.storage.local["mailtrackBook"]` — `{ v:2, me, settings:{ mcpUrl, userEmail, sentDays, windowDays, ownByAddress, useHeaders, autoRefreshMin, requireAccept }, items, syncedUntil, lastSync }`.
  항목은 보낸 메일 하나(받을 곳·회신 메타·첨부 메타·양식·상태·닫음). 회신에는 `review`(pending·accepted·rejected)·`reviewedAt` — 없는 옛 회신은 `pending` 으로 선다.
  일반 메일의 받을 것은 `asks: { list:[{id, kind, label, check}], savedAt, source, review?, marks? }`(더한 칸 — 없으면 칸이 없다, `model.js normalizeAsks`).
  뒤에 보낸 메일은 `followups: [{ id, conversationId, internetMessageId, subject, subjectKey, sentAt, webLink, to, attachments, addedAt, bodyStored? }]`(더한 칸, `normalizeFollowup`),
  받을 곳의 `fixedFrom`(주소를 고친 곳의 옛 주소)·`named`(사람이 정한 이름)도 더한 칸이다. 더한 메일의 본문·첨부는 그 항목의 금고에(메일 id 로), ZIP 은 `00_더한 메일 n_날짜` 폴더와 `메일ID.json` 의 `followups`.
  패널을 열 때마다 통째로 읽으니 바이트는 넣지 않는다. 고치기는 `book.update` 의 줄에 서서 하나씩.
- **금고** IndexedDB `krsMailtrack` v1 — `bodies`(키 `항목\u0001메일`), `files`(키 `항목\u0001메일\u0001첨부`), 둘 다 index `itemId`. 증빙 보관함의 `krsWorkspace`(v1)와 **따로** —
  같은 DB 에 스토어를 더하면 그쪽이 VersionError 로 깨진다. 등록을 지우면 그 항목의 본문·첨부도 지운다.

## 양식 병합

보낸 첨부 중 `.xlsx`·`.docx` 가 양식(`templates`)이다. 상세의 **양식 병합** 칸에서 양식과 같은 종류의 회신 첨부를 골라(기본 전부) 합친 파일을 내려받는다 — 이름 `제목_병합_YYYYMMDD.xlsx|docx`.

- **xlsx** — 시트마다 머리 행 수(자동: 첫 비지 않은 행부터 이어진 행 + 모든 회신이 양식과 똑같이 둔 행, 또는 1~5행)를 정하고, 회신의 같은 이름 시트(없으면 같은 차례)에서
  머리 뒤의 사람이 쓴 행을 차례로 쌓는다(양식과 똑같은 행은 건너뜀). 마지막 머리 행 오른쪽에 **출처** 열(`받을 곳 · 이름 <주소> · 날짜`).
- **docx** — `쌓기`(기본): 회신마다 출처 문단 + 본문, 사이에 쪽 나눔. `표 행 합치기`: 양식의 최상위 표마다 머리 행 아래에 회신마다 출처 행 + 회신의 같은 표의 행.

**한계** (병합 결과에서 알고 쓸 것):

- 워드: 그림·개체(drawing·pict·object)는 `[그림 생략]` 글로 바뀌고, 글상자는 글만 남는다(`[글상자] 글`). 메모·각주·미주 참조·책갈피·내용 컨트롤 꾸밈은 지운다.
  구역 설정은 **양식의 마지막 sectPr 하나만**(회신의 쪽 방향·여백·머리글은 따라오지 않는다). 변경 내용 추적(삽입·삭제 표시)은 그대로 남는다.
  회신은 양식의 사본이라 **스타일·번호 id 가 같다고 본다** — 다르면 Word 가 기본 스타일로 보인다.
- 엑셀: 회신 칸의 서식 번호(`s`)는 회신의 `cellXfs` 수가 양식과 같을 때만 남긴다(다르면 서식 없이). 합친 시트의 **표(tableParts·xl/tables)와 calcChain 은 지운다**(보고서에 주의).
  **수식은 버리고 캐시 값만**, 서식 있는 글(rich text)은 맨 글로. 조건부 서식·데이터 유효성·이름 정의·인쇄 영역은 손대지 않는다 — 행이 늘어 아래로 밀려도 범위는 양식 그대로다.
  숨긴 시트·합칠 행이 없는 시트는 양식 그대로 복사한다.
- 형식: 옛 `.xls`·`.doc`, 매크로·서식 파일(`.xlsm`·`.xlsb`·`.xltx`·`.docm`·`.dotx` …)은 합치지 못한다 — 병합 칸에 잠긴 줄로 "지원하지 않는 형식(.xls) — xlsx 로 저장해 다시 받아 주세요".
  암호·DRM 이 걸린 파일·깨진 파일은 보고서의 `건너뜀` 에 까닭과 함께.
- 결과는 **압축하지 않은(store) ZIP** 이다(`src/zip.js`) — Word·Excel 은 그대로 열지만 파일이 원본보다 크다. 서버가 인라인으로 주지 않은 큰 첨부는 금고에 없어 합칠 수 없다.

## 바깥과 닿는 곳 (이 폴더 밖에서 고친 줄 — 이것뿐)

| 파일 | 무엇 |
|---|---|
| `sidepanel.html` | `<link rel="stylesheet" href="mailtrack/panel.css" />`, 탭 단추 `#tabMail`(R&D 뒤), `<section id="mail" class="mail hidden">`(`.controls` 앞) |
| `sidepanel.js` | `import { createMailPanel } from './mailtrack/index.js'`, `el.tabMail`, `isMail`·`isPanelTab`, `const mail = createMailPanel({...})`, `load()` 의 `mail.reload()`, `applyMode` 의 탭·제목·`mail.show/hide`, `mail.wire()`, 복원할 모드 목록의 `'mail'` |
| `sidepanel.js` · `gongmunpanel.js` · `gmmailbox.js` · `src/gmmail.js` | 발송 성공 또는 **메일 보내기 완료** 시 `registerConsultMail`로 위원별 배정을 전달한다(위원별로 보냈으면 한 통마다, 묶음 표시 `batch` 와 함께). 공문 탭은 장부에 직접 쓰지 않는다. |
| `src/consultreceipt.js` · `references/input.yaml` · `src/inputspec.js` · `src/tasktune.js` · `native/host.mjs` | `sidepanel.js`가 `readConsultText`와 `askConsultReceipt`를 주입한다. 로컬 OCR과 Claude CLI 전용 판독 작업이다. |
| `gongmunpanel.js` · `src/gmmail.js` · `sidepanel.js` · `test/gmconsultcards.test.mjs` | 완료할 때 자문 카드의 파일 지우기 — `clearConsultFiles(done, open)`(배정으로 카드를 찾음, 2026-12-16) |
| `src/consultreceipt.js` · `src/wordpdf.js` · `native/topdf.mjs` · `native/topdf.ps1` · `native/host.mjs` · `sidepanel.js` · `test/consultbundle.test.mjs` | 자문 서류 합본에 `consultBundle: consultBundleDeps`(PDF 묶기 `src/pdf.js buildPdf` · 워드 → PDF `wordToPdf`(다리 작업 `topdf`·`stashRead`) · 위원 성명·소속 `consultExpert`)를 주입한다. 모두 쓸 때 불러온다. |
| `sidepanel.js` · `gongmunpanel.js` · `src/gmmail.js` · `test/gmconsultcards.test.mjs` | 자문 후 공문의 첨부(2026-12-17) — `consultOpinions(order, { fresh, merge, progress })`: 공문 탭이 위원 주소·맡은 문건 → 위원 차례(`expertOf`)를 주면 `consultopinions.js` 가 장부에서 의견서가 왔는지 찾고, merge 면 `consultbundle.js mergeOpinions` 가 PDF 한 파일로 합친다(개인 서류는 넣지 않는다) |
| `actions/spec/gongmun/mail.yaml` · `actions/spec.js` · `test/consultmailflow.test.mjs` · `test/gmmail.test.mjs` · `test/host.test.mjs` | 자문 메일 발송 후 자동 등록과 CLI 검사 명세·연결 테스트 |
| `src/consultshare.js` · `rndpanel.js` · `sidepanel.html` · `test/consultshare.test.mjs` | 자문·메일 내역 공유(2026-12-16) — 장부(`mailtrackBook`)를 읽기만 하고 `status.js consultProgress` 로 위원별 상태를 얻어 과제 공유 폴더의 자문 파일에 싣는다. 모두 완료되면 그 파일을 지운다 |
| `src/mailasks.js` · `references/input.yaml` · `src/inputspec.js` · `src/tasktune.js` · `native/host.mjs` · `sidepanel.js` · `test/mailasks.test.mjs` · `test/host.test.mjs` | 일반 메일의 받을 것(2026-12-17) — `sidepanel.js` 가 `askMailAsks`·`askMailReceipt`(작업 `mailAsk`·`mailReceipt`, 로컬 Claude CLI 만)를 주입한다. 다리는 두 작업을 `consultReceipt` 처럼 도구 없는 단일 호출로 부르고 입력·결과를 기록하지 않는다(`PRIVATE_TASKS`) |
| `manifest.json` | `host_permissions` 의 `http://localhost:5001/*` (`downloads` 권한은 이미 있음) |
| `package.json` | `npm test` 에 `"mailtrack/test/*.test.mjs"` |
| `README.md` | `## 메일 탭` · `## 구조` 의 한 줄 · `## 테스트` 의 한 줄 |
| `test/wiring.test.mjs` | 메일 탭 클릭 리스너 두 줄, 탭 차례(`근태 · 공문 · R&D · 메일 · 회의실 · 차량 · 현황`) |

## 검사

```
node --test "mailtrack/test/*.test.mjs"   # 열 파일 — npm test 에도 들어 있다
node mailtrack/test/<파일>.test.mjs        # 하나만
```

| 파일 | 무엇 |
|---|---|
| `mcp.test.mjs` | 어댑터 — 가짜 Streamable HTTP 서버(`fixtures/mcpfake.mjs`, Graph 꼴 원본 `fixtures/graph.mjs`)로 도구 이름·인자·정규화·첨부 짝짓기·큰 파일 missing·auth/notool/offline |
| `model.test.mjs` · `match.test.mjs` | 받을 곳·N/M·조회 창·출처 · 분류·점수·잇기·수동 덮어쓰기 · 더한 메일의 점수(그 메일을 보낸 뒤만)·옮겨 온 회신·떼기·주소 고치기(그 줄에서 · 도메인 줄 나누기 · 자문 문건 잇기)·관련 정도 |
| `asks.test.mjs` | 받을 것 — 장부 꼴(`normalizeAsks`·자문에는 붙지 않음·`sinceOf`)·인용 떼기·가리기·id·받을 곳마다 세기·판정과 사람 표시·`stageOf` 상태·일반 문서 글 읽기·제안과 판정(근거 없는 받음은 확인 필요)·sync 의 저장·표시·등록의 메일마다 실패 |
| `block.test.mjs` | 메일 보안 알림 — 가리기(스팸 리포트 빼고)·제목 꼬리·본문 표(HTML)와 글 본문·풀기·본문을 받아 볼 알림 고르기, 푼 알림은 점수 2 로 잇되 세지 않는다, 원 메일이 오면 풀림(heldOpen)·옛 장부 다시 맞춤·수락/거부/연결 안 받음(sync.test 에는 갱신 한 바퀴) |
| `sync.test.mjs` | 등록(한 세션·주의/오류 나누기)·갱신(창·새로 이어진 것만·던지지 않음)·수동 조작·지우기·서버에 저장·병합 호출 · 메일 더하기(본문 받기·더한 메일의 회신 세기·따로 등록 옮기기·묶음은 받는 사람의 위원에게만)·받을 곳 고치기 — 기록은 금고 정리 실패만 |
| `store.test.mjs` | 장부의 줄 세우기·onChange, 금고(메모리·가짜 IndexedDB) |
| `xlsx.test.mjs` · `docx.test.mjs` | 병합 — 검사용 Office 바이트(`fixtures/office.mjs`)와 패키지 검사(`checkPackage`) |
| `panel.test.mjs` | 화면 — 흉내 sync 로 칩·자문 위원 줄(이름·상태·서류 n/m, 상세와 같은 글자)·등록 대화(한 건이면 상세+받을 것 정하기, 여러 건이면 목록 강조, 실패한 줄은 까닭)·받을 것(정하기·제안·저장·n/m·저절로 확인·받음 표시·자문은 보기)·목록·상세·병합(지원하지 않는 형식 줄)·zip(요약·메일ID.json 의 메일 ID·첨부 ID·경로·본문.txt 머리)·설정·오류 · 메일 더하기·고치기(카드 띠와 제목 옆 아이콘, 더하기 칸·관련 차례·옮김, 묶음, 고치기 칸·막는 주소, 떼기) · 목록의 인증 글자(칩·위원 줄 — 알림 메일을 열고 카드는 열지 않음, 제목·이름 단추와 카드·줄 어디를 눌러도 상세) · 받을 곳 머리의 메일 아이콘(최근 회신 → 보낸 메일 → 더한 메일, 없으면 없음) |
| `index.test.mjs` | 조립 — import·만들기·`wire()` 만으로는 chrome·indexedDB·fetch 를 건드리지 않음, 진짜 모듈 + 가짜 MCP 서버로 등록 → 갱신 → 병합(진짜 xlsx) → 서버에 저장, 한 일마다 기록 한 줄 |

`test/wiring.test.mjs` 는 jsdom(indexedDB·네트워크 없음)에서 `sidepanel.js` 를 통째로 import 한다 — 이 폴더의 어느 파일도 import·생성 시점에 chrome·indexedDB·fetch·DecompressionStream 을 건드리면 안 된다.

## 살아 있는 서버로 확인한 것 (2026-10-15 오후, 서버를 켠 뒤 — 장부·금고는 메모리, 확장 저장소는 건드리지 않음)

- `tools/list` 에 열두 도구가 다 오고 머리 칩이 `연결됨 · 도구 12개`. 등록 대화가 30일치 보낸 메일 26건을 보인다.
- `mail_query_url` 은 정말 `subject` 없이 온다(`@odata.etag, id, createdDateTime, receivedDateTime, bodyPreview, from`) → 상세(`mail_query_if_emaidID`)로 채워진다. 기간 거르기가 보낸 편지함에 먹는다.
- 첨부 — `mail_attachment_meta` 의 목록과 인라인 바이트가 짝지어지고(docx 두 개, ZIP 머리 `504b0304`), 받은 메일(`test_handler`, `client_filter`·`is_draft`·`select_params`·`top`)은 임시보관·내 메일 없이 온다.
- 끝-끝 — 보낸 메일 셋을 등록(외부 도메인 1곳 · gmail 1곳 · 사내 주소별 4곳)하고 `force` 갱신: 받은 메일 419건에서 conversationId 로 회신 3건을 잇고 본문·첨부 7개(16MB, pptx·pdf·zip 포함)를 금고에 넣었다.
  사내 4곳 중 1곳만 답해 `1/4 진행 중`, gmail 은 `1/1 완료`. 회신의 docx 를 양식과 `stack` 으로 합친 파일은 `[Content_Types].xml` 이 첫 항목이고 XML 파트가 모두 잘 짜였다(그림 2개는 `[그림 생략]`).
- **실측으로 고친 것** — 내가 `Re:` 로 답한 메일을 등록하자 상대가 **먼저** 보낸 메일(같은 conversationId, 2분 25초 전)이 회신으로 잡혀 곧바로 완료가 됐다 → `scoreOf` 가 보낸 때보다 먼저 받은
  메일을 여유 없이 0 으로 가른다(3절 3).

- **메일 보안 알림(2026-10-16)** — 실제 메일함의 block@krs.co.kr 메일 8건(인증 요청 알림 6 · 스팸 리포트 2)을 `mailOf` → `isNotice` → `unwrapNotice` 에 넣어 알림 6건 모두 원 보낸 주소·
  이름(Header From)·제목을 읽었고 스팸 리포트 2건은 알림이 아니라고 갈랐다(그중 하나는 보낸 메일 `… AIP 견적·계약서 송부` 에 대한 외부의 `Re:`). 패널에서 등록 → 갱신 한 바퀴는 아직 돌리지 않았다.

아직 못 본 것: 로그인이 풀렸을 때의 `auth_url` 칩(목록)과 토큰 오류 칩(상세·첨부) · 같은 이름 첨부 둘의 짝짓기 · 서버가 인라인으로 주지 않는 큰 파일의 `서버에 저장` 경로 · 병합한 파일을
Excel·Word 로 실제로 열어 보기(XML 은 잘 짜였지만 화면은 보지 않았다) · 메일 보안 알림을 패널 갱신으로 잇기(위 — 풀기까지만 실제 메일로 봤다).
