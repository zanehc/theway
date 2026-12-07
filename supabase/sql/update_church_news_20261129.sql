-- 2026.11.29 주보 기준 교회소식 갱신 (행사 일정 + 기타 공지).
-- Supabase SQL Editor 에서 한 번 실행한다. 헌금 계좌·생일 등 다른 항목은 건드리지 않는다.
-- 홈 화면이 읽는 행(가장 최근 created_at)만 바꾼다.

UPDATE church_news
SET news = news || jsonb_build_object(
      'events', $json$[
        {
          "title": "크리스마스 선물 보내기 \"노엘 원정대\"",
          "date": "11/29(주일) ~ 12/13(주일)",
          "desc": "미혼부·미혼모 가정의 아동에게 한 가족이 선물 보내기 / 협력기관: 러브더월드(lovetheworld.or.kr) / 문의: 박대중 목사"
        },
        { "title": "성탄 전야제 \"다윗처럼 춤을...\"", "date": "12/24(목) 오후 7시 30분", "desc": "" },
        { "title": "성탄감사예배", "date": "12/25(금) 오전 11시", "desc": "온세대 예배" },
        { "title": "송구영신예배", "date": "12/31(목)", "desc": "온세대 예배" }
      ]$json$::jsonb,
      'etc', '청소년부 목자 모집: 1명 / 문의: 임소영 목자'
    ),
    updated_at = NOW()
WHERE id = (SELECT id FROM church_news ORDER BY created_at DESC LIMIT 1);

-- 확인용
SELECT id, updated_at, jsonb_pretty(news -> 'events') AS events, news ->> 'etc' AS etc
FROM church_news
ORDER BY created_at DESC
LIMIT 1;
