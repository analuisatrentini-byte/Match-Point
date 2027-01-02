import assert from "node:assert/strict";
import test from "node:test";

import crypto from "node:crypto";
import { AuthStore, createAppleAuthClientFromEnv } from "../src/authStore.js";

function captureMailer() {
  const sent = [];
  return {
    sent,
    async sendRecoveryCode(message) {
      sent.push(message);
    }
  };
}

test("email auth supports signup login recovery request and password reset", async () => {
  const mailer = captureMailer();
  const store = new AuthStore({ mailer });

  const signup = await store.signUpWithEmail({
    email: "Ana@example.com",
    username: "ana",
    password: "old-password"
  });
  assert.equal(signup.user.email, "ana@example.com");
  assert.equal(signup.user.username, "ana");
  assert.ok(signup.token);

  const login = await store.loginWithEmail({
    identifier: "ana",
    password: "old-password"
  });
  assert.equal(login.user.id, signup.user.id);

  const recovery = await store.requestPasswordRecovery({ identifier: "ana@example.com" });
  assert.equal(recovery.sent, true);
  assert.equal(mailer.sent.length, 1);
  assert.equal(mailer.sent[0].email, "ana@example.com");

  const reset = await store.resetPassword({
    identifier: "ana",
    code: mailer.sent[0].code,
    newPassword: "new-password"
  });
  assert.equal(reset.user.id, signup.user.id);

  await assert.rejects(
    () => store.loginWithEmail({ identifier: "ana", password: "old-password" }),
    /Credenciais inválidas/
  );

  const relogin = await store.loginWithEmail({
    identifier: "ana@example.com",
    password: "new-password"
  });
  assert.equal(relogin.user.id, signup.user.id);
});

test("apple auth derives user identity from server-validated authorization code", async () => {
  const store = new AuthStore({
    appleAuth: {
      async identityFromAuthorizationCode(code) {
        assert.equal(code, "valid-authorization-code");
        return {
          appleUserID: "apple-real-subject",
          email: "apple@example.com",
          refreshToken: "refresh-token"
        };
      },
      async revokeRefreshToken() {
        return true;
      }
    }
  });

  const session = await store.signInWithApple({
    appleUserID: "spoofed-client-value",
    authorizationCode: "valid-authorization-code",
    displayName: "Ana Apple"
  });

  assert.equal(session.user.externalKey, "apple:apple-real-subject");
  assert.equal(session.user.email, "apple@example.com");
});

test("session identity, expiration, recovery replay and revocation", async ()=>{
  const mailer=captureMailer(), store=new AuthStore({mailer});
  const session=await store.signUpWithEmail({email:"fixture@example.invalid",username:"fixture",password:"old-password"});
  assert.equal((await store.requireUser(session.token)).id,session.user.id);
  assert.equal(store.sessions.has(session.token),false);
  const unknown=await store.requestPasswordRecovery({identifier:"not-found"});
  assert.equal(unknown.sent,false);
  await store.requestPasswordRecovery({identifier:"fixture"});
  const reset={identifier:"fixture",code:mailer.sent[0].code,newPassword:"new-password"};
  const results=await Promise.allSettled([store.resetPassword(reset),store.resetPassword(reset)]);
  assert.equal(results.filter(x=>x.status==="fulfilled").length,1);
  await assert.rejects(()=>store.requireUser(session.token),/Sessão inválida/);
  const fresh=results.find(x=>x.status==="fulfilled").value;
  assert.equal((await store.requireUser(fresh.token)).id,session.user.id);
  await store.deleteAccountForSession(fresh.token);
  await assert.rejects(()=>store.requireUser(fresh.token),/Sessão inválida/);
});

test("Apple token verification rejects invalid signatures and expired claims",async()=>{
  const signer=crypto.generateKeyPairSync("rsa",{modulusLength:2048});
  const client=crypto.generateKeyPairSync("ec",{namedCurve:"prime256v1"});
  const env={APPLE_CLIENT_ID:"fixture.app",APPLE_TEAM_ID:"fixture-team",APPLE_KEY_ID:"fixture-key",APPLE_PRIVATE_KEY:client.privateKey.export({type:"pkcs8",format:"pem"})};
  const now=Math.floor(Date.now()/1000);
  let claims={iss:"https://appleid.apple.com",aud:env.APPLE_CLIENT_ID,sub:"fixture-user",iat:now,exp:now+300,email:"fixture@example.invalid"};
  let tamper=false;
  const encode=v=>Buffer.from(JSON.stringify(v)).toString("base64url");
  const fetchImpl=async url=>{
    if(url.endsWith("/keys"))return new Response(JSON.stringify({keys:[{...signer.publicKey.export({format:"jwk"}),kid:"rsa-fixture",alg:"RS256",use:"sig"}]}));
    const input=encode({alg:"RS256",kid:"rsa-fixture"})+"."+encode(claims);
    const signature=crypto.sign("RSA-SHA256",Buffer.from(input),signer.privateKey);
    if(tamper)signature[0]^=1;
    return new Response(JSON.stringify({id_token:input+"."+signature.toString("base64url"),refresh_token:"fixture"}));
  };
  const apple=createAppleAuthClientFromEnv(env,fetchImpl);
  assert.equal((await apple.identityFromAuthorizationCode("code")).appleUserID,"fixture-user");
  tamper=true;await assert.rejects(()=>apple.identityFromAuthorizationCode("code"),/verificar/);
  tamper=false;claims={...claims,exp:now-1};await assert.rejects(()=>apple.identityFromAuthorizationCode("code"),/inválida/);
});
