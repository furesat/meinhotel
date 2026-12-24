import type { AppLanguage } from "@/lib/i18n";
import { MIN_PASSWORD_LENGTH } from "@/lib/account/session";

const de = {
  loginTitle: "Anmelden",
  loginSubtitle: "Willkommen zurück bei MeinHotel PMS.",
  registerTitle: "Hotel registrieren",
  registerSubtitle: "Konto anlegen, E-Mail bestätigen und das eigene Hotel einrichten.",
  registerCta: "Neu hier? Hotel registrieren",
  registerSubmit: "Konto erstellen",
  haveAccount: "Schon ein Konto? Anmelden",
  forgotLink: "Passwort vergessen?",
  forgotTitle: "Passwort zurücksetzen",
  forgotSubtitle: "Wir schicken Ihnen einen Link, mit dem Sie ein neues Passwort festlegen.",
  forgotSubmit: "Link anfordern",
  forgotSent: "Falls es ein Konto mit dieser E-Mail-Adresse gibt, ist der Link unterwegs. Bitte auch im Spam-Ordner nachsehen.",
  backToLogin: "Zurück zur Anmeldung",
  privacyHint: "Informationen zur Verarbeitung Ihrer Daten:",
  privacy: "Datenschutz",
  passwordHint: `Mindestens ${MIN_PASSWORD_LENGTH} Zeichen.`,
  registered: "Fast fertig: Wir haben Ihnen eine E-Mail geschickt. Bitte den Link darin öffnen, dann können Sie Ihr Hotel anlegen.",
  openTitle: { signup: "E-Mail-Adresse bestätigen", recovery: "Neues Passwort festlegen", invite: "Einladung annehmen" },
  openBody: {
    signup: "Ein Klick noch, dann ist Ihr Konto aktiv.",
    recovery: "Weiter zum Festlegen Ihres neuen Passworts.",
    invite: "Bestätigen Sie die Einladung und legen Sie danach Ihr Passwort fest.",
  },
  openSubmit: "Weiter",
  accountTitle: "Mein Konto",
  accountSubtitle: "Zugang und Passwort. Gilt nur für Ihre Person, nicht für das Hotel.",
  email: "E-Mail",
  hotel: "Hotel",
  role: "Rolle",
  noHotel: "Noch keinem Hotel zugeordnet",
  passwordTitle: "Passwort ändern",
  passwordSetTitle: "Neues Passwort festlegen",
  passwordSetSubtitle: "Danach geht es direkt ins PMS.",
  currentPassword: "Aktuelles Passwort",
  newPassword: "Neues Passwort",
  repeatPassword: "Neues Passwort wiederholen",
  savePassword: "Passwort speichern",
  passwordSaved: "Passwort geändert. Andere angemeldete Geräte wurden abgemeldet.",
  roles: { owner: "Inhaber", manager: "Manager", front_office: "Rezeption", housekeeping: "Housekeeping", accounting: "Buchhaltung", staff: "Mitarbeiter" } as Record<string, string>,
  errors: {
    required: "Bitte E-Mail und Passwort eingeben.",
    credentials: "E-Mail oder Passwort stimmt nicht.",
    unconfirmed: "Die E-Mail-Adresse ist noch nicht bestätigt. Bitte den Link in unserer E-Mail öffnen oder über „Passwort vergessen?“ einen neuen anfordern.",
    tooMany: "Zu viele Versuche. Bitte in einigen Minuten erneut probieren.",
    passwordShort: `Das Passwort braucht mindestens ${MIN_PASSWORD_LENGTH} Zeichen.`,
    passwordWeak: "Dieses Passwort ist zu leicht zu erraten. Bitte ein anderes wählen.",
    passwordSame: "Das neue Passwort muss sich vom bisherigen unterscheiden.",
    passwordMismatch: "Die beiden neuen Passwörter stimmen nicht überein.",
    currentWrong: "Das aktuelle Passwort stimmt nicht.",
    linkInvalid: "Dieser Link ist abgelaufen oder wurde schon benutzt. Über „Passwort vergessen?“ bekommen Sie einen neuen.",
    signupClosed: "Die Registrierung ist derzeit geschlossen.",
    emailInvalid: "Bitte eine gültige E-Mail-Adresse eingeben.",
    mailFailed: "Die E-Mail konnte nicht gesendet werden. Bitte später erneut versuchen.",
    unknown: "Das hat nicht geklappt. Bitte erneut versuchen.",
  },
  invite: {
    sent: "Einladung gesendet. Die Person legt über den Link in der E-Mail ihr Passwort fest.",
    added: "Mitglied hinzugefügt.",
    mailOff: "Für diese Adresse gibt es noch kein Konto, und der E-Mail-Versand ist nicht eingerichtet. Die Person kann sich unter „Hotel registrieren“ selbst ein Konto anlegen; danach hier noch einmal hinzufügen.",
    mailFailed: "Das Mitglied wurde angelegt, aber die Einladung konnte nicht gesendet werden. Über „Passwort vergessen?“ auf der Anmeldeseite kommt die Person trotzdem hinein.",
    ownerOnly: "Nur Inhaber können Mitglieder hinzufügen.",
  },
  mail: {
    greeting: "Guten Tag,",
    signup: { subject: "Bitte E-Mail-Adresse bestätigen", body: "für diese Adresse wurde ein Konto bei MeinHotel PMS angelegt. Bitte bestätigen Sie die Adresse, danach können Sie Ihr Hotel einrichten.", button: "E-Mail-Adresse bestätigen" },
    recovery: { subject: "Neues Passwort festlegen", body: "Sie haben einen Link zum Zurücksetzen Ihres Passworts angefordert.", button: "Neues Passwort festlegen" },
    invite: { subject: "Einladung zu {hotel}", body: "{hotel} hat Sie als {role} zu MeinHotel PMS eingeladen. Bitte nehmen Sie die Einladung an und legen Sie Ihr Passwort fest.", button: "Einladung annehmen" },
    added: { subject: "Zugang zu {hotel}", body: "{hotel} hat Sie als {role} in MeinHotel PMS hinzugefügt. Sie melden sich mit Ihrem bestehenden Konto an.", button: "Zur Anmeldung" },
    expiry: "Der Link gilt nur kurze Zeit und nur einmal. Ist er abgelaufen, fordern Sie auf der Anmeldeseite über „Passwort vergessen?“ einen neuen an.",
    ignore: "Haben Sie das nicht veranlasst, können Sie diese E-Mail ignorieren.",
    linkFallback: "Falls die Schaltfläche nicht funktioniert:",
  },
};

export type AccountStrings = typeof de;

const en: AccountStrings = {
  loginTitle: "Sign in",
  loginSubtitle: "Welcome back to MeinHotel PMS.",
  registerTitle: "Register your hotel",
  registerSubtitle: "Create an account, confirm your email and set up your hotel.",
  registerCta: "New here? Register your hotel",
  registerSubmit: "Create account",
  haveAccount: "Already have an account? Sign in",
  forgotLink: "Forgot your password?",
  forgotTitle: "Reset your password",
  forgotSubtitle: "We will send you a link to set a new password.",
  forgotSubmit: "Request link",
  forgotSent: "If there is an account with this email address, the link is on its way. Please check your spam folder too.",
  backToLogin: "Back to sign-in",
  privacyHint: "How we process your data:",
  privacy: "Privacy",
  passwordHint: `At least ${MIN_PASSWORD_LENGTH} characters.`,
  registered: "Almost done: we have sent you an email. Open the link in it, then you can set up your hotel.",
  openTitle: { signup: "Confirm your email address", recovery: "Set a new password", invite: "Accept the invitation" },
  openBody: {
    signup: "One more click and your account is active.",
    recovery: "Continue to set your new password.",
    invite: "Confirm the invitation, then set your password.",
  },
  openSubmit: "Continue",
  accountTitle: "My account",
  accountSubtitle: "Your access and password. This is about you, not the hotel.",
  email: "Email",
  hotel: "Hotel",
  role: "Role",
  noHotel: "Not assigned to a hotel yet",
  passwordTitle: "Change password",
  passwordSetTitle: "Set a new password",
  passwordSetSubtitle: "You will go straight to the PMS afterwards.",
  currentPassword: "Current password",
  newPassword: "New password",
  repeatPassword: "Repeat new password",
  savePassword: "Save password",
  passwordSaved: "Password changed. Other signed-in devices have been signed out.",
  roles: { owner: "Owner", manager: "Manager", front_office: "Front office", housekeeping: "Housekeeping", accounting: "Accounting", staff: "Staff" },
  errors: {
    required: "Please enter your email and password.",
    credentials: "Email or password is incorrect.",
    unconfirmed: "This email address has not been confirmed yet. Open the link in our email, or request a new one via “Forgot your password?”.",
    tooMany: "Too many attempts. Please try again in a few minutes.",
    passwordShort: `The password needs at least ${MIN_PASSWORD_LENGTH} characters.`,
    passwordWeak: "This password is too easy to guess. Please choose another one.",
    passwordSame: "The new password must be different from the current one.",
    passwordMismatch: "The two new passwords do not match.",
    currentWrong: "The current password is incorrect.",
    linkInvalid: "This link has expired or was already used. Request a new one via “Forgot your password?”.",
    signupClosed: "Registration is currently closed.",
    emailInvalid: "Please enter a valid email address.",
    mailFailed: "The email could not be sent. Please try again later.",
    unknown: "That did not work. Please try again.",
  },
  invite: {
    sent: "Invitation sent. The person sets their password via the link in the email.",
    added: "Member added.",
    mailOff: "There is no account for this address yet, and email sending is not set up. The person can create an account under “Register your hotel”; then add them here again.",
    mailFailed: "The member was added, but the invitation could not be sent. The person can still get in via “Forgot your password?” on the sign-in page.",
    ownerOnly: "Only owners can add members.",
  },
  mail: {
    greeting: "Hello,",
    signup: { subject: "Please confirm your email address", body: "an account at MeinHotel PMS was created for this address. Please confirm the address, then you can set up your hotel.", button: "Confirm email address" },
    recovery: { subject: "Set a new password", body: "you requested a link to reset your password.", button: "Set a new password" },
    invite: { subject: "Invitation to {hotel}", body: "{hotel} has invited you to MeinHotel PMS as {role}. Please accept the invitation and set your password.", button: "Accept invitation" },
    added: { subject: "Access to {hotel}", body: "{hotel} has added you to MeinHotel PMS as {role}. Sign in with your existing account.", button: "Go to sign-in" },
    expiry: "The link is valid for a short time and works once. If it has expired, request a new one via “Forgot your password?” on the sign-in page.",
    ignore: "If you did not request this, you can ignore this email.",
    linkFallback: "If the button does not work:",
  },
};

const tr: AccountStrings = {
  loginTitle: "Giriş yap",
  loginSubtitle: "MeinHotel PMS'e tekrar hoş geldiniz.",
  registerTitle: "Otelini kaydet",
  registerSubtitle: "Hesap oluştur, e-postanı onayla ve otelini kur.",
  registerCta: "Yeni misin? Otelini kaydet",
  registerSubmit: "Hesap oluştur",
  haveAccount: "Hesabın var mı? Giriş yap",
  forgotLink: "Şifreni mi unuttun?",
  forgotTitle: "Şifreyi sıfırla",
  forgotSubtitle: "Yeni şifre belirlemen için sana bir bağlantı göndereceğiz.",
  forgotSubmit: "Bağlantı iste",
  forgotSent: "Bu e-posta adresiyle bir hesap varsa bağlantı yola çıktı. Lütfen spam klasörüne de bak.",
  backToLogin: "Girişe dön",
  privacyHint: "Verilerinin işlenmesi hakkında bilgi:",
  privacy: "Gizlilik",
  passwordHint: `En az ${MIN_PASSWORD_LENGTH} karakter.`,
  registered: "Neredeyse bitti: Sana bir e-posta gönderdik. İçindeki bağlantıyı aç, ardından otelini kurabilirsin.",
  openTitle: { signup: "E-posta adresini onayla", recovery: "Yeni şifre belirle", invite: "Daveti kabul et" },
  openBody: {
    signup: "Bir tık daha, sonra hesabın aktif.",
    recovery: "Yeni şifreni belirlemek için devam et.",
    invite: "Daveti onayla, ardından şifreni belirle.",
  },
  openSubmit: "Devam et",
  accountTitle: "Hesabım",
  accountSubtitle: "Erişim ve şifre. Otel için değil, yalnızca senin için geçerli.",
  email: "E-posta",
  hotel: "Otel",
  role: "Rol",
  noHotel: "Henüz bir otele bağlı değil",
  passwordTitle: "Şifre değiştir",
  passwordSetTitle: "Yeni şifre belirle",
  passwordSetSubtitle: "Ardından doğrudan PMS açılır.",
  currentPassword: "Mevcut şifre",
  newPassword: "Yeni şifre",
  repeatPassword: "Yeni şifre (tekrar)",
  savePassword: "Şifreyi kaydet",
  passwordSaved: "Şifre değiştirildi. Diğer açık oturumlar kapatıldı.",
  roles: { owner: "Sahip", manager: "Yönetici", front_office: "Resepsiyon", housekeeping: "Kat hizmetleri", accounting: "Muhasebe", staff: "Personel" },
  errors: {
    required: "Lütfen e-posta ve şifre gir.",
    credentials: "E-posta veya şifre yanlış.",
    unconfirmed: "E-posta adresi henüz onaylanmadı. E-postamızdaki bağlantıyı aç veya “Şifreni mi unuttun?” ile yenisini iste.",
    tooMany: "Çok fazla deneme yapıldı. Lütfen birkaç dakika sonra tekrar dene.",
    passwordShort: `Şifre en az ${MIN_PASSWORD_LENGTH} karakter olmalı.`,
    passwordWeak: "Bu şifre çok kolay tahmin edilir. Lütfen başka bir şifre seç.",
    passwordSame: "Yeni şifre mevcut şifreden farklı olmalı.",
    passwordMismatch: "Yeni şifreler birbiriyle aynı değil.",
    currentWrong: "Mevcut şifre yanlış.",
    linkInvalid: "Bu bağlantının süresi doldu veya daha önce kullanıldı. “Şifreni mi unuttun?” ile yenisini alabilirsin.",
    signupClosed: "Kayıt şu anda kapalı.",
    emailInvalid: "Lütfen geçerli bir e-posta adresi gir.",
    mailFailed: "E-posta gönderilemedi. Lütfen daha sonra tekrar dene.",
    unknown: "İşlem başarısız oldu. Lütfen tekrar dene.",
  },
  invite: {
    sent: "Davet gönderildi. Kişi, e-postadaki bağlantıdan şifresini belirler.",
    added: "Üye eklendi.",
    mailOff: "Bu adres için henüz hesap yok ve e-posta gönderimi kurulmamış. Kişi “Otelini kaydet” ile kendi hesabını açabilir; sonra burada tekrar ekle.",
    mailFailed: "Üye eklendi ama davet gönderilemedi. Kişi, giriş sayfasındaki “Şifreni mi unuttun?” ile yine de girebilir.",
    ownerOnly: "Yalnızca otel sahipleri üye ekleyebilir.",
  },
  mail: {
    greeting: "Merhaba,",
    signup: { subject: "Lütfen e-posta adresinizi onaylayın", body: "bu adres için MeinHotel PMS'te bir hesap oluşturuldu. Lütfen adresi onaylayın, ardından otelinizi kurabilirsiniz.", button: "E-posta adresini onayla" },
    recovery: { subject: "Yeni şifre belirleyin", body: "şifrenizi sıfırlamak için bir bağlantı istediniz.", button: "Yeni şifre belirle" },
    invite: { subject: "{hotel} daveti", body: "{hotel} sizi {role} olarak MeinHotel PMS'e davet etti. Lütfen daveti kabul edip şifrenizi belirleyin.", button: "Daveti kabul et" },
    added: { subject: "{hotel} erişimi", body: "{hotel} sizi {role} olarak MeinHotel PMS'e ekledi. Mevcut hesabınızla giriş yapabilirsiniz.", button: "Giriş sayfası" },
    expiry: "Bağlantı kısa süre ve yalnızca bir kez geçerlidir. Süresi dolduysa giriş sayfasındaki “Şifreni mi unuttun?” ile yenisini isteyin.",
    ignore: "Bunu siz istemediyseniz bu e-postayı yok sayabilirsiniz.",
    linkFallback: "Düğme çalışmazsa:",
  },
};

const DICTIONARIES: Record<AppLanguage, AccountStrings> = { de, en, tr };

export function getAccountStrings(language: string | null | undefined): AccountStrings {
  return DICTIONARIES[language as AppLanguage] ?? de;
}

export type AccountErrorKey = keyof AccountStrings["errors"];

export function isAccountErrorKey(value: unknown): value is AccountErrorKey {
  return typeof value === "string" && Object.hasOwn(de.errors, value);
}

/** Supabase answers in English; the user only ever sees one of our own sentences. */
export function accountErrorKey(error: { code?: string; status?: number } | null | undefined): AccountErrorKey {
  switch (error?.code) {
    case "invalid_credentials":
    case "user_not_found":
      return "credentials";
    case "email_not_confirmed":
      return "unconfirmed";
    case "weak_password":
      return "passwordWeak";
    case "same_password":
      return "passwordSame";
    case "signup_disabled":
    case "email_provider_disabled":
      return "signupClosed";
    case "email_address_invalid":
    case "validation_failed":
      return "emailInvalid";
    case "otp_expired":
    case "otp_disabled":
      return "linkInvalid";
    case "over_request_rate_limit":
    case "over_email_send_rate_limit":
      return "tooMany";
    default:
      return error?.status === 429 ? "tooMany" : "unknown";
  }
}
