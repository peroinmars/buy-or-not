// 알림 암호화와 열쇠: 표준의 예제, 다른 구현과 맞대 본다
import { createECDH, randomBytes } from 'node:crypto'; import assert from 'node:assert'; import * as ece from 'http_ece'; import * as m from '../../scripts/alert.mjs';
// RFC 8291 부록 A의 예제
const as = createECDH('prime256v1'); as.setPrivateKey(Buffer.from('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', 'base64url'));
const got = m.encrypt('When I grow up, I want to be a watermelon', 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg', as, Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url')).toString('base64url');
assert.equal(got, 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN'); console.log('RFC 8291 예제와 같음');
// 다른 구현으로 풀어 보기
const ua = createECDH('prime256v1'); ua.generateKeys(); const auth = randomBytes(16);
const text = JSON.stringify({ web_push: 8030, notification: { title: '청상추 도매가가 하루 새 23% 올랐어요' } });
const plain = ece.decrypt(m.encrypt(text, ua.getPublicKey().toString('base64url'), auth.toString('base64url')), { version: 'aes128gcm', privateKey: ua, authSecret: auth.toString('base64url') }).toString();
assert.equal(plain, text); console.log('http_ece로 풀림');
// 인증키에서 만든 열쇠: 늘 같고, 쓰임새마다 다르다
const a = m.pair('good+key/==', 'send'), b = m.pair('good+key/==', 'send'), c = m.pair('good+key/==', 'phone'), d = m.pair('good+key/=', 'send');
assert(a.pub.equals(b.pub) && !a.pub.equals(c.pub) && !a.pub.equals(d.pub) && a.pub.length === 65 && a.pub[0] === 4); console.log('열쇠 만들기 이상 없음', a.pub.toString('base64url').length);
for (let i = 0; i < 300; i++) m.pair('k' + i, 'send'); // 앞자리가 0인 경우까지
console.log('열쇠 300개 이상 없음');
console.log('모두 통과\n');
