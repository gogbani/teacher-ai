(function () {
  var d = window.LysnaI18n.dictionaries;
  var keys = ['createTitle','createSub','createPrompt','createLink','loginTitle','loginSub','loginPrompt','loginLink','loginError','loginUnavailable','alreadyExists'];
  var strings = {
    en: ['Create account','Enter your email and password to create your account.','Already have an account?','Sign in','Sign in','Enter your email and password to sign in.','Don\'t have an account?','Create account','Email or password is incorrect.','Unable to sign in. Please try again.','An account already exists for this email. Select Sign in.'],
    ar: ['إنشاء حساب','أدخل بريدك الإلكتروني وكلمة المرور لإنشاء حسابك.','لديك حساب بالفعل؟','تسجيل الدخول','تسجيل الدخول','أدخل بريدك الإلكتروني وكلمة المرور للدخول إلى حسابك.','ليس لديك حساب؟','إنشاء حساب','البريد الإلكتروني أو كلمة المرور غير صحيحة.','تعذّر تسجيل الدخول. يُرجى المحاولة مرة أخرى.','يوجد حساب بهذا البريد الإلكتروني. اختر تسجيل الدخول.'],
    de: ['Konto erstellen','Gib deine E-Mail-Adresse und dein Passwort ein, um ein Konto zu erstellen.','Du hast bereits ein Konto?','Anmelden','Anmelden','Gib deine E-Mail-Adresse und dein Passwort ein, um dich anzumelden.','Du hast noch kein Konto?','Konto erstellen','E-Mail-Adresse oder Passwort ist falsch.','Anmeldung fehlgeschlagen. Bitte versuche es erneut.','Für diese E-Mail-Adresse gibt es bereits ein Konto. Wähle „Anmelden“.']
  };
  Object.keys(strings).forEach(function (lang) {
    keys.forEach(function (key, i) { d[lang]['entry.' + key] = strings[lang][i]; });
  });
})();
