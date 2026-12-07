import { json, type ActionFunctionArgs } from '@remix-run/node';
import { requireRole } from '~/lib/auth.server';

export async function loader() {
  return json({ error: 'Method not allowed' }, { status: 405 });
}

// 교회소식(헌금 계좌 포함) 수정 — 관리자만 가능
export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, { status: 405 });

  const auth = await requireRole(request, ['admin']);
  if (!auth.ok) return json({ success: false, error: auth.message }, { status: auth.status });

  let news: unknown;
  try {
    ({ news } = await request.json());
  } catch {
    return json({ success: false, error: '잘못된 요청 형식입니다.' }, { status: 400 });
  }
  if (!news || typeof news !== 'object') {
    return json({ success: false, error: '저장할 소식 내용이 없습니다.' }, { status: 400 });
  }

  const { error } = await auth.db
    .from('church_news')
    .upsert(
      { id: 'singleton', news, updated_at: new Date().toISOString() },
      { onConflict: 'id' }
    );

  if (error) {
    console.error('[update-church-news] upsert error:', error);
    return json({ success: false, error: '저장에 실패했습니다.' }, { status: 500 });
  }
  return json({ success: true });
}
