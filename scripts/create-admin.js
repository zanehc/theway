import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';

dotenv.config();

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseServiceKey) {
  console.error('SUPABASE_URL과 SUPABASE_SERVICE_ROLE_KEY 환경변수가 필요합니다.');
  process.exit(1);
}

// 관리자 계정 정보는 코드에 적지 않고 실행할 때 환경변수로 받는다.
//   ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run create-admin
const adminEmail = process.env.ADMIN_EMAIL;
const adminPassword = process.env.ADMIN_PASSWORD;

if (!adminEmail || !adminPassword || adminPassword.length < 12) {
  console.error('ADMIN_EMAIL 과 ADMIN_PASSWORD(12자 이상) 환경변수를 지정해 주세요.');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseServiceKey);

async function createAdminUser() {
  try {
    console.log('관리자 계정을 생성하는 중...');

    // 1. 사용자 계정 생성
    const { data: authData, error: authError } = await supabase.auth.admin.createUser({
      email: adminEmail,
      password: adminPassword,
      email_confirm: true,
      user_metadata: {
        name: '관리자',
        role: 'admin'
      }
    });

    if (authError) {
      console.error('사용자 생성 오류:', authError);
      return;
    }

    console.log('사용자 계정 생성 완료:', authData.user.email);

    // 2. users 테이블에 관리자 정보 추가
    const { data: userData, error: userError } = await supabase
      .from('users')
      .insert({
        id: authData.user.id,
        email: adminEmail,
        name: '관리자',
        role: 'admin',
        church_group: '관리자'
      })
      .select()
      .single();

    if (userError) {
      console.error('사용자 정보 저장 오류:', userError);
      return;
    }

    console.log('관리자 정보 저장 완료:', userData);

    console.log('\n✅ 관리자 계정 생성 완료!');
    console.log('이메일:', adminEmail);
    console.log('역할: admin');

  } catch (error) {
    console.error('관리자 계정 생성 중 오류 발생:', error);
  }
}

createAdminUser(); 