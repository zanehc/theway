// 교회소식 기본값 (2026.11.29 주보 기준).
// DB(church_news 테이블)에 저장된 소식이 없을 때만 쓰인다. 실제 운영 내용은
// 홈 화면의 "편집" 또는 /admin/news 에서 저장한 DB 값이 우선한다.

export type ChurchNewsEvent = { title: string; date: string; desc: string };
export type ChurchNewsBirthday = { name: string; date: string };
export type ChurchNewsAccount = { bank: string; number: string; owner: string };

export type ChurchNews = {
  registerNotice: string;
  events: ChurchNewsEvent[];
  birthdays: ChurchNewsBirthday[];
  offeringAccounts: ChurchNewsAccount[];
  etc: string;
};

export const DEFAULT_NEWS: ChurchNews = {
  registerNotice: "예수 그리스도 안에서 교회 등록을 원하시는 분은 예배 후 담임목사에게 말씀해 주세요.",
  events: [
    {
      title: '크리스마스 선물 보내기 "노엘 원정대"',
      date: "11/29(주일) ~ 12/13(주일)",
      desc: "미혼부·미혼모 가정의 아동에게 한 가족이 선물 보내기 / 협력기관: 러브더월드(lovetheworld.or.kr) / 문의: 박대중 목사",
    },
    { title: '성탄 전야제 "다윗처럼 춤을..."', date: "12/24(목) 오후 7시 30분", desc: "" },
    { title: "성탄감사예배", date: "12/25(금) 오전 11시", desc: "온세대 예배" },
    { title: "송구영신예배", date: "12/31(목)", desc: "온세대 예배" },
  ],
  birthdays: [],
  offeringAccounts: [
    { bank: "국민", number: "359301-04-070463", owner: "길을여는교회" },
    { bank: "국민", number: "897001-00-044203", owner: "구제 / 선교" },
    { bank: "국민", number: "897001-00-014048", owner: "건축" },
    { bank: "카카오뱅크", number: "3333-29-6621229", owner: "Cafe 이음 (편도영)" },
  ],
  etc: "청소년부 목자 모집: 1명 / 문의: 임소영 목자",
};
