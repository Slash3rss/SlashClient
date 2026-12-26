import { KEEP as REQUESTS_KEPT } from './requests.ts';
import { CLOUDFLARE_RANGES } from './proxies.ts';
import { BURST_LIMITS, COUNTED_PER_DAY, EDIT_WINDOW_MS } from './chatLimits.ts';
import { CHALLENGE_SETTING_DEFS } from './challenges.ts';
import { REFERRAL_SETTING_DEFS } from './referrals.ts';
import { CHAT_PICTURE, IMAGE_LIMITS } from './chatImages.ts';
import { CHAT_KEY_SETTING_DEFS } from './chatKeys.ts';
import { chatMediaSettingDefs } from './chatMediaLimits.ts';
import { MAX_LOGO_BYTES } from './clanLogos.ts';
import { BLOCKED_TAGS, BLOCKED_WORDS, CLAN_LIMITS } from './clans.ts';
import { COMMUNITY_LIMITS } from './communityStore.ts';
import { COMMUNITY_MEDIA_LIMITS } from './communityMedia.ts';
import { BUGS_SETTING_DEFS } from './bugsMode.ts';
import { BOT_SETTING_DEFS } from './botLog.ts';
import { BUG_TICKET_DEFS } from './bugTickets.ts';
import { DISCORD_ROLE_SETTING_DEFS } from './discordRoles.ts';
import { BANNER_DEFS, FEATURE_DEFS } from './features.ts';
import { POPULAR_SETTING_DEFS } from './friendsPopular.ts';
import { FISH_ATLAS_SETTING_DEFS } from './fishAtlas.ts';
import { GIF_SETTING_DEFS } from './gifs.ts';
import { ALIASES_DEFAULT, ICON_SETTING_DEFAULTS } from './partners.ts';
import { PUSH_SETTING_DEFS } from './push.ts';
import { RANK_SETTING_DEFS } from './ranks.ts';
import { GROUP_LIMITS } from './groups.ts';
import { MEDIA_LIMITS } from './media.ts';
import { OFFLINE_SKIN_SETTING_DEFS } from './offlineSkins.ts';
import { MAX_PER_DAY as REFUNDS_PER_DAY, REFUND_WINDOW_DAYS } from './payments/refunds.ts';
import { CLOUD_LIMITS } from './profileCloud.ts';
import { DEFAULT_PRIVACY, VISIBILITIES } from './profiles.ts';
import { SHARE_LIMITS } from './profileShares.ts';
import type { SettingCategory, SettingDef } from './settings.ts';
import { DEFAULT_MIN_FREE } from './storage.ts';
import { STREAM_SETTING_DEFS } from './streams/settings.ts';
import { SUGGESTION_SETTING_DEFS } from './suggestions.ts';
import { BENCHMARK_DAYS } from './benchmarkShares.ts';
import { LOG_DAYS, LOGS_PER_DAY, LOGS_PER_DAY_EACH, MAX_ANONYMOUS_LOG, MAX_LOG } from './tracker.ts';

/**
 * Every setting the admin panel can change (settings.ts). The defaults are the constants the code
 * used before (imported where they live, so they cannot drift apart); the rate limits were numbers
 * in app.ts and are written here as they were there.
 */

export const CATEGORIES: { id: SettingCategory; label: string; labelEn: string }[] = [
  { id: 'features', label: 'Funkcje', labelEn: 'Features' },
  { id: 'banner', label: 'Komunikat', labelEn: 'Announcement' },
  { id: 'chat', label: 'Czat', labelEn: 'Chat' },
  { id: 'chatKeys', label: 'Klucze czatu', labelEn: 'Chat keys' },
  { id: 'media', label: 'Zdjęcia i klipy', labelEn: 'Pictures and clips' },
  { id: 'chatMedia', label: 'Multimedia w czatach', labelEn: 'Chat media' },
  { id: 'gifs', label: 'GIF-y i naklejki', labelEn: 'GIFs and stickers' },
  { id: 'cloud', label: 'Profile w chmurze', labelEn: 'Cloud profiles' },
  { id: 'clans', label: 'Klany', labelEn: 'Clans' },
  { id: 'groups', label: 'Grupy', labelEn: 'Groups' },
  { id: 'communities', label: 'Społeczności', labelEn: 'Communities' },
  { id: 'sparks', label: 'Osiągnięcia i Iskry', labelEn: 'Achievements and sparks' },
  { id: 'invites', label: 'Zaproszenia', labelEn: 'Invites' },
  { id: 'support', label: 'Wsparcie', labelEn: 'Support' },
  { id: 'profiles', label: 'Profile publiczne', labelEn: 'Public profiles' },
  { id: 'security', label: 'Bezpieczeństwo i limity', labelEn: 'Security and limits' },
  { id: 'storage', label: 'Przechowywanie', labelEn: 'Storage' },
  { id: 'moderation', label: 'Moderacja', labelEn: 'Moderation' },
  { id: 'streams', label: 'Streamy', labelEn: 'Streams' },
  { id: 'servers', label: 'Lista serwerów', labelEn: 'Server list' },
  { id: 'suggestions', label: 'Propozycje znajomych', labelEn: 'Friend suggestions' },
  { id: 'friendsPopular', label: 'Popularne wśród znajomych', labelEn: 'Popular among friends' },
  { id: 'fishAtlas', label: 'Atlas ryb', labelEn: 'Fish atlas' },
  { id: 'push', label: 'Powiadomienia na telefon', labelEn: 'Phone notifications' },
  { id: 'wiki', label: 'Wiki', labelEn: 'Wiki' },
  { id: 'skins', label: 'Skiny kont offline', labelEn: 'Offline account skins' },
  { id: 'discord', label: 'Discord', labelEn: 'Discord' },
  { id: 'bugs', label: 'Zgłoszenia', labelEn: 'Bug reports' },
  { id: 'downloads', label: 'Pobieranie i aktualizacje', labelEn: 'Downloads and updates' },
];

const MB = 1024 * 1024;
type Def = Omit<SettingDef, 'category'>;
const group = (category: SettingCategory, defs: Def[]): SettingDef[] => defs.map((d) => ({ ...d, category }));
/** A per-minute rate limit (a token bucket per account or address). */
const rate = (key: string, label: string, labelEn: string, value: number, description: string, max = 10_000): Def =>
  ({ key, label, labelEn, description, type: 'int', default: value, min: 1, max, unit: '/min' });
const bytes = (key: string, label: string, labelEn: string, value: number, description: string, min: number, max: number, bytesUnit: 'MB' | 'KB' = 'MB'): Def =>
  ({ key, label, labelEn, description, type: 'bytes', default: value, min, max, bytesUnit });

export const SETTING_DEFS: SettingDef[] = [
  ...FEATURE_DEFS,
  ...RANK_SETTING_DEFS,
  ...BANNER_DEFS,
  ...DISCORD_ROLE_SETTING_DEFS,
  ...BOT_SETTING_DEFS,
  ...BUGS_SETTING_DEFS,
  ...BUG_TICKET_DEFS,
  ...OFFLINE_SKIN_SETTING_DEFS,

  ...group('chat', [
    { key: 'chat.burstMessages', label: 'Wiadomości pod rząd', labelEn: 'Messages in a row', description: 'Najwięcej wiadomości (i zdjęć) w jednej rozmowie w oknie poniżej; kolejna dostaje „zwolnij”.', type: 'int', default: BURST_LIMITS.messages, min: 1, max: 100 },
    { key: 'chat.burstSeconds', label: 'Okno wiadomości pod rząd', labelEn: 'Burst window', description: 'Długość okna, w którym liczą się wiadomości pod rząd.', type: 'duration', default: BURST_LIMITS.seconds, min: 1, max: 600, unit: 's' },
    { key: 'chat.burstStrikes', label: 'Ostrzeżenia do blokady', labelEn: 'Strikes before a hold', description: 'Ile razy w minucie można trafić na limit, zanim gracz dostanie krótką blokadę we wszystkich rozmowach.', type: 'int', default: BURST_LIMITS.strikes, min: 1, max: 50 },
    { key: 'chat.holdSeconds', label: 'Długość blokady', labelEn: 'Hold length', description: 'Jak długo gracz nie może pisać po przekroczeniu ostrzeżeń.', type: 'duration', default: BURST_LIMITS.muteSeconds, min: 0, max: 3600, unit: 's' },
    { key: 'chat.editWindowMinutes', label: 'Czas na edycję wiadomości', labelEn: 'Edit window', description: 'Jak długo po wysłaniu autor może zmienić tekst (0: bez edycji). Klienci dostają tę wartość z historią.', type: 'duration', default: EDIT_WINDOW_MS / 60_000, min: 0, max: 1440, unit: 'min' },
    { key: 'chat.inviteMinutes', label: 'Ważność zaproszeń do gry', labelEn: 'Game invites last', description: 'Jak długo po wysłaniu zaproszenie „Dołącz” działa; potem launcher i gra pokazują „Zaproszenie wygasło”. Zaproszenia drużyny wygasają razem z drużyną. 0: nie wygasają.', type: 'duration', default: 30, min: 0, max: 10080, unit: 'min' },
    rate('chat.messagesPerMinute', 'Wiadomości na minutę', 'Messages per minute', 40, 'Na konto, we wszystkich rozmowach razem (prywatne, grupy, społeczności).'),
    rate('chat.editsPerMinute', 'Edycje i usunięcia na minutę', 'Edits and deletions per minute', 30, 'Na konto.'),
    rate('chat.friendRequestsPerMinute', 'Zaproszenia do znajomych na minutę', 'Friend requests per minute', 15, 'Na konto.'),
  ]),

  ...group('media', [
    bytes('media.imageBytes', 'Największy zrzut ekranu', 'Largest screenshot', MEDIA_LIMITS.imageBytes, 'Linki do zrzutów (PNG, JPEG).', 64 * 1024, 200 * MB),
    bytes('media.clipBytes', 'Największy klip', 'Largest clip', MEDIA_LIMITS.clipBytes, 'Klipy MJPEG (ok. 2 MB na sekundę).', 1 * MB, 2048 * MB),
    { key: 'media.days', label: 'Ważność linku', labelEn: 'Link lifetime', description: 'Ile dni działa nowy link (już wysłane mają swoją datę).', type: 'duration', default: MEDIA_LIMITS.days, min: 1, max: 3650, unit: 'dni' },
    { key: 'media.maxActive', label: 'Linków na gracza', labelEn: 'Links per player', description: 'Najwięcej aktywnych linków jednego gracza (wspierający mają więcej: mnożnik poziomu).', type: 'int', default: MEDIA_LIMITS.maxActive, min: 1, max: 100_000 },
    bytes('media.quotaBytes', 'Miejsce na gracza', 'Space per player', MEDIA_LIMITS.quotaBytes, 'Wszystkie zrzuty i klipy jednego gracza razem (wspierający: razy mnożnik).', 1 * MB, 1024 * 1024 * MB),
    rate('media.uploadsPerMinute', 'Wysyłanie zrzutów i klipów na minutę', 'Uploads per minute', 6, 'Na konto.'),
    rate('media.viewsPerMinute', 'Otwarcia linków na minutę', 'Link views per minute', 60, 'Na adres IP.'),
    { key: 'media.uploadsAtOnce', label: 'Wysyłki naraz na konto', labelEn: 'Uploads at once per account', description: 'Ile plików jedno konto może wysyłać jednocześnie (zrzuty, klipy, profile w chmurze, udostępniane paczki i zdjęcia w czatach razem); każdy czeka w pamięci serwera, aż dojdzie w całości.', type: 'int', default: 2, min: 1, max: 20 },
    bytes('chatImages.maxBytes', 'Największe zdjęcie w czacie', 'Largest chat picture', IMAGE_LIMITS.maxBytes, 'Zaszyfrowane zdjęcie w wiadomości.', 64 * 1024, 50 * MB),
    { key: 'chatImages.perDay', label: 'Zdjęć w czacie dziennie', labelEn: 'Chat pictures a day', description: 'Na konto.', type: 'int', default: IMAGE_LIMITS.perDay, min: 1, max: 10_000 },
    bytes('chatImages.bytesPerDay', 'Rozmiar zdjęć w czacie dziennie', 'Chat pictures\' size a day', IMAGE_LIMITS.bytesPerDay, 'Na konto.', 1 * MB, 100 * 1024 * MB),
    { key: 'chatImages.days', label: 'Przechowywanie zdjęć z czatu', labelEn: 'Chat pictures kept', description: 'Rozmowy prywatne: po tylu dniach zdjęcie znika z serwera (wiadomość zostaje). Grupy, klany i społeczności mają swoje w „Multimedia w czatach”.', type: 'duration', default: IMAGE_LIMITS.days, min: 1, max: 3650, unit: 'dni', risky: true },
    rate('chatImages.uploadsPerMinute', 'Wysyłanie zdjęć w czacie na minutę', 'Chat picture uploads per minute', 10, 'Na konto.'),
    rate('chatImages.downloadsPerMinute', 'Pobrania zdjęć z czatu na minutę', 'Chat picture downloads per minute', 120, 'Na konto.'),
    { key: 'chatImages.maxSide', label: 'Rozdzielczość zdjęć w czacie', labelEn: 'Chat picture resolution', description: 'Dłuższy bok wysyłanego zdjęcia w pikselach; większe launcher zmniejsza przed wysłaniem (launcher 0.9.80+, starsze: 1920).', type: 'int', default: CHAT_PICTURE.maxSide, min: 640, max: 3840 },
    { key: 'chatImages.quality', label: 'Jakość zdjęć w czacie', labelEn: 'Chat picture quality', description: 'Jakość JPEG wysyłanych zdjęć (launcher 0.9.80+, starsze: 88). Zdjęcie większe niż „Największe zdjęcie w czacie” launcher wysyła w niższej jakości.', type: 'int', default: CHAT_PICTURE.quality, min: 50, max: 100 },
  ]),

  ...group('cloud', [
    bytes('cloud.maxBytes', 'Największy profil w chmurze', 'Largest cloud profile', CLOUD_LIMITS.maxBytes, 'Jedna paczka profilu. Serwer trzyma ją w pamięci w czasie zapisu, stąd najwyżej 256 MB.', 1 * MB, 256 * MB),
    { key: 'cloud.maxProfiles', label: 'Profili w chmurze na gracza', labelEn: 'Cloud profiles per player', description: 'Wspierający: razy mnożnik poziomu.', type: 'int', default: CLOUD_LIMITS.maxProfiles, min: 1, max: 10_000 },
    bytes('cloud.quotaBytes', 'Miejsce w chmurze na gracza', 'Cloud space per player', CLOUD_LIMITS.quotaBytes, 'Wszystkie profile jednego gracza razem (wspierający: razy mnożnik).', 1 * MB, 1024 * 1024 * MB),
    rate('cloud.uploadsPerMinute', 'Zapisy profili na minutę', 'Cloud saves per minute', 10, 'Na konto.'),
    rate('cloud.downloadsPerMinute', 'Pobrania profili na minutę', 'Cloud downloads per minute', 30, 'Na konto.'),
    bytes('shares.maxBytes', 'Największy profil udostępniony kodem', 'Largest shared profile', SHARE_LIMITS.maxBytes, 'Profile udostępniane kodem (8 znaków). Najwyżej 256 MB, jak w chmurze. Launcher 0.9.88 i starsze: zawsze do 50 MB.', 1 * MB, 256 * MB),
    { key: 'shares.days', label: 'Ważność kodu profilu', labelEn: 'Share code lifetime', description: 'Ile dni działa nowy kod.', type: 'duration', default: SHARE_LIMITS.days, min: 1, max: 3650, unit: 'dni' },
    { key: 'shares.maxActive', label: 'Kodów na gracza', labelEn: 'Codes per player', description: 'Najwięcej aktywnych kodów jednego gracza.', type: 'int', default: SHARE_LIMITS.maxActive, min: 1, max: 10_000 },
    bytes('shares.quotaBytes', 'Miejsce na kody na gracza', 'Share space per player', SHARE_LIMITS.quotaBytes, 'Wszystkie udostępnione profile jednego gracza razem.', 1 * MB, 1024 * 1024 * MB),
    rate('shares.uploadsPerMinute', 'Udostępnienia profili na minutę', 'Shares per minute', 6, 'Na konto.'),
    rate('shares.downloadsPerMinute', 'Pobrania profili z kodu na minutę', 'Share downloads per minute', 30, 'Na adres IP.'),
  ]),

  ...group('clans', [
    { key: 'clans.maxMembers', label: 'Członków klanu', labelEn: 'Clan members', description: 'Najwięcej osób w klanie (czat klanu jest szyfrowany dla każdego, więc najwyżej 50).', type: 'int', default: CLAN_LIMITS.members, min: 2, max: CLAN_LIMITS.members },
    { key: 'clans.maxInvites', label: 'Oczekujących zaproszeń', labelEn: 'Pending invites', description: 'Ile zaproszeń klan może mieć wysłanych naraz.', type: 'int', default: CLAN_LIMITS.invites, min: 1, max: 1000 },
    { key: 'clans.nameMax', label: 'Najdłuższa nazwa klanu', labelEn: 'Longest clan name', description: 'Znaki (najmniej 3). Istniejące nazwy zostają.', type: 'int', default: CLAN_LIMITS.nameMax, min: 3, max: 64 },
    bytes('clans.logoBytes', 'Największe logo (klany i społeczności)', 'Largest logo (clans and communities)', MAX_LOGO_BYTES, 'PNG 64×64.', 1024, 256 * 1024, 'KB'),
    rate('clans.logosPerMinute', 'Wysyłanie logo na minutę', 'Logo uploads per minute', 6, 'Na konto (klany).'),
  ]),

  ...group('groups', [
    { key: 'groups.size', label: 'Osób w grupie', labelEn: 'Group members', description: 'Razem z twórcą. Launcher zakłada najwyżej 16 (wiadomości są szyfrowane dla każdego), więc można tylko zmniejszyć.', type: 'int', default: GROUP_LIMITS.size, min: 2, max: GROUP_LIMITS.size },
    { key: 'groups.maxGroups', label: 'Grup na gracza', labelEn: 'Groups per player', description: 'W ilu grupach (bez czatu klanu) gracz może być.', type: 'int', default: GROUP_LIMITS.maxGroups, min: 1, max: 1000 },
    rate('groups.changesPerMinute', 'Zmiany w grupach i klanach na minutę', 'Group and clan changes per minute', 20, 'Tworzenie, dodawanie, usuwanie osób, zmiany nazw (grupy i klany razem).'),
  ]),

  ...group('communities', [
    { key: 'communities.members', label: 'Członków społeczności', labelEn: 'Community members', description: 'Razem z właścicielem.', type: 'int', default: COMMUNITY_LIMITS.members, min: 2, max: 1_000_000 },
    { key: 'communities.perPlayer', label: 'Społeczności na gracza', labelEn: 'Communities per player', description: 'W ilu społecznościach gracz może być.', type: 'int', default: COMMUNITY_LIMITS.perPlayer, min: 1, max: 1000 },
    { key: 'communities.owned', label: 'Własnych społeczności', labelEn: 'Owned communities', description: 'Ile społeczności gracz może założyć.', type: 'int', default: COMMUNITY_LIMITS.owned, min: 0, max: 1000 },
    { key: 'communities.invites', label: 'Oczekujących zaproszeń', labelEn: 'Pending invites', description: 'Na społeczność.', type: 'int', default: COMMUNITY_LIMITS.invites, min: 1, max: 100_000 },
    { key: 'communities.requests', label: 'Oczekujących próśb o dołączenie', labelEn: 'Pending join requests', description: 'Na społeczność.', type: 'int', default: COMMUNITY_LIMITS.requests, min: 1, max: 100_000 },
    { key: 'communities.nameMin', label: 'Najkrótsza nazwa', labelEn: 'Shortest name', description: 'Znaki.', type: 'int', default: COMMUNITY_LIMITS.nameMin, min: 1, max: 40 },
    { key: 'communities.nameMax', label: 'Najdłuższa nazwa', labelEn: 'Longest name', description: 'Znaki. Istniejące nazwy zostają.', type: 'int', default: COMMUNITY_LIMITS.nameMax, min: 3, max: 100 },
    { key: 'communities.description', label: 'Najdłuższy opis', labelEn: 'Longest description', description: 'Znaki.', type: 'int', default: COMMUNITY_LIMITS.description, min: 0, max: 5000 },
    { key: 'communities.message', label: 'Najdłuższa wiadomość', labelEn: 'Longest message', description: 'Znaki, w czacie społeczności (nieszyfrowanym).', type: 'int', default: COMMUNITY_LIMITS.message, min: 1, max: 10_000 },
    { key: 'communities.muteMinutes', label: 'Najdłuższe wyciszenie', labelEn: 'Longest mute', description: 'Moderatorzy społeczności nie wyciszą na dłużej.', type: 'duration', default: COMMUNITY_LIMITS.muteMinutes, min: 1, max: 525_600, unit: 'min' },
    { key: 'communities.mentions', label: 'Wzmianek w wiadomości', labelEn: 'Mentions per message', description: 'Ile @nicków z jednej wiadomości dostaje powiadomienie.', type: 'int', default: COMMUNITY_LIMITS.mentions, min: 0, max: 100 },
    { key: 'communities.reactions', label: 'Różnych reakcji pod wiadomością', labelEn: 'Different reactions per message', description: 'Ile różnych emoji może być pod jedną wiadomością (każdy członek może dodać każde z nich).', type: 'int', default: COMMUNITY_LIMITS.reactions, min: 1, max: 60 },
    { key: 'communities.pins', label: 'Przypiętych wiadomości w kanale', labelEn: 'Pinned messages per channel', description: 'Moderatorzy nie przypną więcej, dopóki któraś nie zostanie odpięta.', type: 'int', default: COMMUNITY_LIMITS.pins, min: 1, max: 1000 },
    { key: 'communities.channels', label: 'Kanałów w społeczności', labelEn: 'Channels per community', description: 'Razem z dwoma wbudowanymi (Ogólny, Ogłoszenia).', type: 'int', default: COMMUNITY_LIMITS.channels, min: 2, max: 200 },
    { key: 'communities.roles', label: 'Własnych ról w społeczności', labelEn: 'Custom roles per community', description: 'Poza wbudowanymi (założyciel, administrator, moderator, członek).', type: 'int', default: COMMUNITY_LIMITS.roles, min: 0, max: 100 },
    rate('communities.createPerMinute', 'Zakładanie społeczności na minutę', 'Communities created per minute', 3, 'Na konto.'),
    rate('communities.joinPerMinute', 'Dołączanie na minutę', 'Joins per minute', 20, 'Na konto.'),
    rate('communities.changesPerMinute', 'Zmiany w społecznościach na minutę', 'Community changes per minute', 60, 'Na konto (role, zaproszenia, ustawienia).'),
    rate('communities.logosPerMinute', 'Wysyłanie logo społeczności na minutę', 'Community logo uploads per minute', 6, 'Na konto.'),
    rate('communities.reportsPerMinute', 'Zgłoszenia wiadomości na minutę', 'Message reports per minute', 10, 'Na konto.'),
    rate('communities.reactionsPerMinute', 'Reakcje na minutę', 'Reactions per minute', 60, 'Na konto: dodanie lub zdjęcie reakcji pod wiadomością społeczności.'),
    rate('communities.linkLookupsPerMinute', 'Sprawdzanie linków zaproszeń na minutę', 'Invite link lookups per minute', 20, 'Na konto w launcherze i na adres na stronie zaproszenia (kodów nie da się zgadywać).'),

  ]),

  // pictures in communities' chats (communityMedia.ts): not encrypted, kept on the server as JPEG
  ...group('chatMedia', [
    bytes('communities.imageBytes', 'Największe zdjęcie w społeczności', 'Largest community picture', COMMUNITY_MEDIA_LIMITS.imageBytes, 'JPEG bez metadanych (launcher zmniejsza zrzuty do 1920 px).', 64 * 1024, 50 * MB),
    { key: 'communities.imagesPerDay', label: 'Zdjęć w społecznościach dziennie', labelEn: 'Community pictures a day', description: 'Na konto, we wszystkich społecznościach razem.', type: 'int', default: COMMUNITY_MEDIA_LIMITS.imagesPerDay, min: 0, max: 10_000 },
    { key: 'communities.imageDays', label: 'Przechowywanie zdjęć ze społeczności', labelEn: 'Community pictures kept', description: 'Po tylu dniach zdjęcie znika z serwera (wiadomość zostaje z napisem, że wygasło).', type: 'duration', default: COMMUNITY_MEDIA_LIMITS.imageDays, min: 1, max: 3650, unit: 'dni', risky: true },
  ]),

  // limits of pictures in group, clan and community chats: each chat's store, keeping time, size and pictures per member a day (chatMediaLimits.ts)
  ...group('chatMedia', chatMediaSettingDefs()),
  ...group('chatKeys', CHAT_KEY_SETTING_DEFS),
  // GIFs and stickers from GIPHY or Tenor (gifs.ts)
  ...GIF_SETTING_DEFS,

  ...group('sparks', [
    { key: 'sparks.messagesPerDay', label: 'Wiadomości liczone dziennie', labelEn: 'Messages counted a day', description: 'Do osiągnięć za wiadomości liczy się najwyżej tyle wiadomości dziennie (od północy czasu polskiego).', type: 'int', default: COUNTED_PER_DAY, min: 0, max: 10_000 },
  ]),
  ...CHALLENGE_SETTING_DEFS,
  // inviting friends with one's code (referrals.ts)
  ...REFERRAL_SETTING_DEFS,

  ...group('support', [
    { key: 'support.refundWindowDays', label: 'Okno na zwrot', labelEn: 'Refund window', description: 'Ile dni po płatności gracz sam może poprosić o zwrot. Regulamin obiecuje 14 dni (prawo konsumenta), więc nie mniej.', type: 'duration', default: REFUND_WINDOW_DAYS, min: 14, max: 365, unit: 'dni', risky: true },
    { key: 'support.refundsPerDay', label: 'Próśb o zwrot dziennie', labelEn: 'Refund requests a day', description: 'Na konto.', type: 'int', default: REFUNDS_PER_DAY, min: 1, max: 100 },
    { key: 'support.quarterLimitPln', label: 'Limit przychodu w kwartale', labelEn: 'Revenue limit a quarter', description: 'Działalność nierejestrowana: najwięcej, ile wsparcie może przynieść w kwartale kalendarzowym (w 2026 r. 225% płacy minimalnej, 10 813 zł). Po dojściu do progu poniżej nowe płatności czekają do następnego kwartału. 0 = bez limitu (firma zarejestrowana).', descriptionEn: 'Unregistered business: the most support may bring in a calendar quarter (in 2026, 225% of the minimum wage, PLN 10,813). Past the threshold below, new payments wait for the next quarter. 0 = no limit (a registered business).', type: 'int', default: 0, min: 0, max: 10_000_000, unit: 'zł', risky: true },
    { key: 'support.limitStopPercent', label: 'Próg wstrzymania płatności', labelEn: 'Payment pause threshold', description: 'Przy jakiej części limitu kwartału nowe płatności się wstrzymują. Odnowienia wsparcia co miesiąc wpływają dalej, więc reszta limitu jest dla nich.', descriptionEn: 'At what share of the quarter\'s limit new payments pause. Monthly renewals still come in, so the rest of the limit is their room.', type: 'int', default: 90, min: 50, max: 100, unit: '%' },
    { key: 'support.eurRateGrosze', label: 'Kurs euro do limitu', labelEn: 'Euro rate for the limit', description: 'Ile groszy liczyć za 1 € wpłacone w euro (np. 430 = 4,30 zł). Do rozliczenia podatku liczy się kurs NBP, to tylko przybliżenie do pilnowania limitu.', descriptionEn: 'How many grosze one euro paid counts for (e.g. 430 = PLN 4.30). Taxes use the NBP rate; this is only an estimate for keeping to the limit.', type: 'int', default: 430, min: 100, max: 2000, unit: 'gr' },
    rate('support.checkoutsPerMinute', 'Rozpoczęte płatności na minutę', 'Checkouts per minute', 6, 'Na konto i na adres IP.'),
    rate('support.webhooksPerMinute', 'Powiadomienia operatorów płatności na minutę', 'Payment provider webhooks per minute', 600, 'Na adres IP (Stripe, PayPal i inni wysyłają je po każdej płatności).', 100_000),
    rate('support.refundsPerMinute', 'Prośby o zwrot na minutę', 'Refund requests per minute', 4, 'Na konto.'),
  ]),

  ...group('profiles', [
    rate('profiles.viewsPerMinute', 'Wyświetlenia profili na minutę', 'Profile views per minute', 120, 'Strony /u/<nick>, ich obrazki i publiczne strony społeczności, na adres IP.'),
    { key: 'profiles.defaultVisibility', label: 'Domyślna widoczność profilu', labelEn: 'Default profile visibility', description: 'Dla graczy, którzy nie wybrali sami (public: wszyscy, friends: znajomi, private: nikt). Zmienia też istniejące profile bez własnego wyboru.', type: 'enum', options: [...VISIBILITIES], default: DEFAULT_PRIVACY.visibility, risky: true },
    { key: 'profiles.handleChanges', label: 'Gracze zmieniają nick sami', labelEn: 'Players change their nick themselves', description: 'Na stronie konta i w launcherze (Znajomi → konto). Stary adres profilu prowadzi dalej do gracza, dopóki ktoś inny nie weźmie tego nicku.', descriptionEn: 'On the account page and in the launcher (Friends → account). The old profile address keeps leading to the player until someone else takes that nick.', type: 'bool', default: true },
    { key: 'profiles.handleChangeDays', label: 'Zmiana nicku co', labelEn: 'Nick change every', description: 'Ile dni gracz czeka, zanim znów zmieni nick (0: bez czekania). Zmiany z panelu admina się nie liczą.', descriptionEn: 'How many days a player waits before changing the nick again (0: no waiting). Changes from the admin panel do not count.', type: 'duration', default: 30, min: 0, max: 3650, unit: 'dni' },
    { key: 'profiles.signupProviders', label: 'Konto bez Minecrafta', labelEn: 'Accounts without Minecraft', description: 'Którymi sposobami logowania (microsoft, discord, google, github) gracz może założyć konto SlashClient bez konta Minecraft; nick bierze się z imienia na koncie i można go potem zmienić. Pusta lista: konta zakłada się tylko kontem Minecraft w launcherze. Działa, gdy włączona jest rejestracja nowych kont.', descriptionEn: 'Which sign-ins (microsoft, discord, google, github) can create a SlashClient account without a Minecraft account; the nick comes from the name on the account and can be changed later. An empty list: accounts are created only with a Minecraft account in the launcher. Works while new accounts are switched on.', type: 'list', default: ['microsoft', 'discord', 'google', 'github'], lower: true, maxItems: 4, maxLength: 20, risky: true },
    { key: 'profiles.defaultIndexable', label: 'Domyślnie w wyszukiwarkach', labelEn: 'Indexed by default', description: 'Czy profil bez własnego wyboru może trafić do Google (sitemap). Zmienia też istniejące profile bez własnego wyboru.', type: 'bool', default: DEFAULT_PRIVACY.indexable, risky: true },
  ]),

  ...group('security', [
    // the LAN relay (/v1/lan): generous enough for an ordinary game with friends
    { key: 'lan.tunnels', label: 'Połączenia LAN przez serwer naraz', labelEn: 'LAN connections through the server at once', description: 'Ile połączeń „Graj ze znajomymi” (przekaźnik LAN) może mieć jedno konto naraz, jako host albo dołączający.', type: 'int', default: 16, min: 1, max: 1000 },
    { key: 'lan.tunnelKbps', label: 'Prędkość jednego połączenia LAN', labelEn: 'Speed of one LAN connection', description: 'Najwyżej tyle KB na sekundę w każdą stronę przez przekaźnik LAN (gra po prostu czeka, nic nie ginie).', type: 'int', default: 4096, min: 64, max: 1_000_000, unit: 'KB/s' },
    rate('lan.joinsPerMinute', 'Dołączanie przez LAN na minutę', 'LAN joins per minute', 30, 'Na konto: ile razy na minutę można dołączyć do świata znajomego przez przekaźnik LAN (też te, na które host jeszcze nie odpowiedział).', 1000),
    { key: 'lan.dailyMb', label: 'Przekaźnik LAN na dobę', labelEn: 'LAN relay a day', description: 'Ile MB jedno konto może przesłać przez przekaźnik LAN w ciągu doby; potem połączenie się kończy do następnej doby.', type: 'int', default: 20_480, min: 1, max: 10_000_000, unit: 'MB' },
    { key: 'security.trustedProxies', label: 'Adresy Cloudflare (zaufane pośredniki)', labelEn: 'Cloudflare addresses (trusted proxies)', description: 'Gdy zapytanie przychodzi z tych adresów, adres gracza bierzemy z nagłówka CF-Connecting-IP (dziennik zapytań w panelu, limity na adres IP). Z innych adresów nagłówek jest pomijany. Jeden zakres na linię, np. 173.245.48.0/20; aktualna lista: cloudflare.com/ips.', descriptionEn: 'When a request comes from these addresses, the player’s address is taken from the CF-Connecting-IP header (the panel’s request log, per-address limits). From other addresses the header is ignored. One range per line, e.g. 173.245.48.0/20; the current list: cloudflare.com/ips.', type: 'list', default: [...CLOUDFLARE_RANGES], lower: true, maxItems: 200, maxLength: 50, risky: true },
    rate('security.loginsPerMinute', 'Logowania na minutę', 'Sign-ins per minute', 10, 'Na adres IP.', 1000),
    { key: 'security.sessionIdleDays', label: 'Wylogowanie po bezczynności', labelEn: 'Sign-out after idle', description: 'Sesja nieużywana tyle dni wygasa.', type: 'duration', default: 90, min: 1, max: 3650, unit: 'dni', risky: true },
    rate('security.gamePerMinute', 'Zapytania gry na minutę', 'Game requests per minute', 120, 'Logo SlashClient w grze (heartbeat, lookup, link), na adres IP (kilka gier z jednego domu dzieli limit).'),
    { key: 'security.lookupUuids', label: 'Graczy w jednym zapytaniu gry', labelEn: 'Players in one game lookup', description: 'Ilu graczy z listy (Tab) gra może sprawdzić naraz (logo, peleryny, klany). Mod pyta o najwyżej 250, więc mniej niż to psuje logo na dużych serwerach.', type: 'int', default: 250, min: 50, max: 5000 },
    { key: 'security.socketMessagesPer10s', label: 'Wiadomości połączenia na żywo na 10 s', labelEn: 'Live connection messages per 10 s', description: 'Ile wiadomości (status, pisanie, pozycja) może wysłać jedno konto w ciągu 10 sekund, przez wszystkie swoje połączenia razem (launcher, aplikacja); nadmiar jest pomijany.', type: 'int', default: 20, min: 5, max: 1000 },
    { key: 'security.socketsPerUser', label: 'Połączenia na żywo jednego konta', labelEn: 'Live connections per account', description: 'Ile połączeń naraz (launchery, aplikacja na telefonie) może mieć jedno konto; nowe ponad to zamyka najstarsze (zwykle to, które zostało po uśpionym komputerze).', type: 'int', default: 8, min: 2, max: 100 },
    rate('security.socketConnectsPerMinute', 'Nowe połączenia na żywo na minutę', 'New live connections per minute', 60, 'Na adres IP (sieć /64 dla IPv6); launcher po odmowie łączy się ponownie za chwilę.'),
    rate('security.profileChangesPerMinute', 'Zmiany profilu na minutę', 'Profile changes per minute', 120, 'Na konto: zmiany kosmetyków, awatara i widoczności serwera, które idą do znajomych.'),
    rate('security.serverIconsPerMinute', 'Ikony serwerów na minutę', 'Server icons per minute', 30, 'Na adres IP: ikony serwerów Minecraft, które serwer odczytuje sam (strona „Dołącz do gry”, status Discorda); odczytane już ikony z pamięci nie liczą się do limitu.', 1000),
    { key: 'serverIcons.hours', label: 'Jak długo pamiętać ikonę serwera', labelEn: 'How long a server icon is kept', description: 'Po tylu godzinach ikona serwera Minecraft jest odczytywana ponownie (zmieniona ikona pojawi się najpóźniej po tym czasie). Serwer bez ikony albo nieodpowiadający jest pytany znowu po 10 minutach.', type: 'int', default: 6, min: 1, max: 168, unit: 'h' },
    rate('security.releaseLookupsPerMinute', 'Sprawdzanie starszych wydań na minutę', 'Older release lookups per minute', 30, 'Na adres IP: notki jednego wydania i pliki starszej wersji launchera (powrót do niej), o które serwer pyta GitHub.'),
    { key: 'security.bodyKb', label: 'Największe zapytanie JSON', labelEn: 'Largest JSON request', description: 'Rozmiar treści zwykłego zapytania do API (nie plików). Zaszyfrowana wiadomość czatu potrzebuje do 16 KB, więc mniej się nie da.', type: 'int', default: 16, min: 16, max: 1024, unit: 'KB' },
    rate('security.skinLookupsPerMinute', 'Nowe skiny z Mojanga na minutę', 'New skins from Mojang per minute', 60, 'Skiny i twarze graczy (podgląd 3D, awatary), których serwer jeszcze nie ma: na adres IP. Zapamiętane nie liczą się.'),
    { key: 'security.gamePlayersPerAddress', label: 'Gracze z logo SlashClient z jednego adresu', labelEn: 'Players with the SlashClient logo from one address', description: 'Gra zgłasza się bez konta, więc jeden adres IP może naraz oznaczyć tylu graczy jako grających z SlashClientem (kilka osób w domu).', type: 'int', default: 10, min: 1, max: 10_000 },
    rate('security.emotesPerMinute', 'Emotki na minutę', 'Emotes per minute', 20, 'Na konto.'),
    { key: 'security.sprayGapSeconds', label: 'Odstęp między sprayami', labelEn: 'Gap between sprays', description: 'Najkrótszy odstęp między sprayami jednego konta.', type: 'duration', default: 3, min: 0, max: 3600, unit: 's' },
    rate('security.spraysPerMinute', 'Spraye na minutę', 'Sprays per minute', 20, 'Na konto.'),
    rate('security.reportsPerMinute', 'Zgłoszenia błędów i logi na minutę', 'Bug reports and logs per minute', 6, 'Na adres IP.'),
    rate('security.waypointsPerMinute', 'Udostępnione punkty na minutę', 'Waypoints shared per minute', 20, 'Na konto.'),
    rate('security.partiesPerMinute', 'Drużyny na minutę', 'Parties per minute', 6, 'Na konto.'),
    rate('security.partyAnswersPerMinute', 'Odpowiedzi na zaproszenia do drużyn na minutę', 'Party answers per minute', 30, 'Na konto (przyjęcie, odrzucenie, wyjście z drużyny).'),
    rate('security.positionsPerMinute', 'Pozycje dla znajomych na minutę', 'Positions for friends per minute', 40, 'Na konto (gra wysyła co 2 s, gdy gracz udostępnia pozycję; co najmniej 1,5 s odstępu).'),
    rate('security.curseforgePerMinute', 'Zapytania CurseForge na minutę', 'CurseForge requests per minute', 240, 'Na adres IP (wyszukiwanie i instalowanie modpacków przez klucz serwera).', 100_000),
  ]),

  ...group('storage', [
    { key: 'storage.requestsKept', label: 'Zapamiętane zapytania', labelEn: 'Requests kept', description: 'Ile ostatnich zapytań pokazuje dziennik zapytań (pamięć serwera; baza trzyma je do 7 dni).', type: 'int', default: REQUESTS_KEPT, min: 1000, max: 500_000 },
    { key: 'storage.minFreeMb', label: 'Wolne miejsce na dysku serwera', labelEn: 'Free space kept on the server\'s disk', description: 'Poniżej tego dysk serwera nie przyjmuje nowych plików (idą do innych magazynów).', type: 'int', default: DEFAULT_MIN_FREE / MB, min: 0, max: 10_000_000, unit: 'MB', env: 'STORAGE_MIN_FREE_MB' },
    { key: 'logs.days', label: 'Przechowywanie logów (/logi)', labelEn: 'Logs kept (/logi)', description: 'Ile dni działa link do logu udostępnionego z launchera.', type: 'duration', default: LOG_DAYS, min: 1, max: 3650, unit: 'dni' },
    bytes('logs.maxBytes', 'Największy log', 'Largest log', MAX_LOG, 'Log wysyłany z launchera.', 64 * 1024, 64 * MB),
    bytes('logs.maxAnonymousBytes', 'Największy log bez konta', 'Largest log without an account', MAX_ANONYMOUS_LOG, 'Log od kogoś, kto nie jest zalogowany (nie większy niż „Największy log”).', 64 * 1024, 64 * MB),
    { key: 'logs.dailyMb', label: 'Logi na dobę (razem)', labelEn: 'Logs a day (all together)', description: 'Ile MB logów serwer przyjmuje w ciągu doby od wszystkich graczy razem; potem odmawia do następnej doby.', type: 'int', default: LOGS_PER_DAY / MB, min: 1, max: 1_000_000, unit: 'MB' },
    rate('logs.viewsPerMinute', 'Otwarcia logów na minutę', 'Log views per minute', 60, 'Na adres IP (strony /logi/<id>).'),
    { key: 'benchmarks.days', label: 'Przechowywanie wyników benchmarka (/benchmark)', labelEn: 'Benchmark results kept (/benchmark)', description: 'Ile dni działa link do wyniku benchmarka udostępnionego z launchera.', type: 'duration', default: BENCHMARK_DAYS, min: 1, max: 3650, unit: 'dni' },
    rate('benchmarks.sharesPerMinute', 'Udostępnione wyniki benchmarka na minutę', 'Benchmark results shared per minute', 6, 'Na adres IP.'),
    { key: 'benchmarks.perHour', label: 'Udostępnione wyniki benchmarka na godzinę (razem)', labelEn: 'Benchmark results shared per hour (in total)', description: 'Ze wszystkich adresów razem: wyniki udostępnia się bez konta, więc to chroni bazę przed zalaniem z wielu adresów. To tylko bezpiecznik – powinien być dużo wyższy niż limit jednego adresu, bo kilka adresów nie może go wyczerpać zwykłym graczom.', type: 'int', default: 5000, min: 1, max: 100_000, unit: '/h' },
    rate('benchmarks.viewsPerMinute', 'Otwarcia wyników benchmarka na minutę', 'Benchmark result views per minute', 60, 'Na adres IP (strony /benchmark/<id>).'),
    { key: 'logs.dailyMbEach', label: 'Logi na dobę (jedno konto lub adres)', labelEn: 'Logs a day (one account or address)', description: 'Ile MB logów przyjmuje się w ciągu doby od jednego konta, a bez konta od jednego adresu IP.', type: 'int', default: LOGS_PER_DAY_EACH / MB, min: 1, max: 1_000_000, unit: 'MB' },
  ]),

  ...group('moderation', [
    { key: 'moderation.blockedWords', label: 'Zakazane słowa', labelEn: 'Blocked words', description: 'Nie mogą wystąpić w tagu ani nazwie klanu i społeczności, ani w opisie społeczności (także z cyframi zamiast liter, bez polskich znaków). Jedno na linię, małymi literami.', type: 'list', default: [...BLOCKED_WORDS], lower: true, maxItems: 1000, maxLength: 40 },
    { key: 'moderation.adminLogDays', label: 'Dziennik administracyjny', labelEn: 'Admin log', description: 'Jak długo trzymać wpisy dziennika działań administratorów. Polityka prywatności podaje 3 lata – zmień ją razem z tym.', descriptionEn: 'How long the admin actions log keeps its entries. The privacy policy says 3 years – change it together with this.', type: 'duration', default: 3 * 365, min: 30, max: 3650, unit: 'dni', risky: true },
    { key: 'moderation.deletedAccountDays', label: 'Przywracanie usuniętych kont', labelEn: 'Restoring deleted accounts', description: 'Ile dni po usunięciu w panelu konto można przywrócić (Konta → Usunięte konta). Potem jego kopia znika na zawsze. Polityka prywatności obiecuje najwyżej 30 dni.', descriptionEn: 'How many days after deleting it in the panel an account can be restored (Accounts → Deleted accounts). Then its copy is gone for good. The privacy policy promises at most 30 days.', type: 'duration', default: 30, min: 1, max: 30, unit: 'dni' },
    { key: 'moderation.blockedTags', label: 'Zakazane całe tagi', labelEn: 'Blocked whole tags', description: 'Krótkie, które są w porządku w środku słowa, ale nie jako cały tag. Jedno na linię.', type: 'list', default: [...BLOCKED_TAGS], lower: true, maxItems: 1000, maxLength: 6 },
  ]),

  ...STREAM_SETTING_DEFS,

  // friend suggestions from players met recently (suggestions.ts)
  ...SUGGESTION_SETTING_DEFS,
  // mods, packs, shaders and servers the friends use (friendsPopular.ts)
  ...POPULAR_SETTING_DEFS,
  // the SkyUp fish atlases from the game, for the admin panel (fishAtlas.ts)
  ...FISH_ATLAS_SETTING_DEFS,

  // the wiki's pictures uploaded in the panel (wiki/routes.ts); the wiki itself is switched in "Funkcje"
  ...group('wiki', [
    { ...bytes('wiki.maxImageBytes', 'Największy obrazek', 'Largest picture', 2 * MB, 'Największy obrazek (PNG, JPEG, WebP), który można wgrać do wiki w panelu admina. Zrzuty najlepiej zapisywać jako WebP, do ok. 120 kB.', 100 * 1024, 20 * MB, 'KB'),
      descriptionEn: 'The largest picture (PNG, JPEG, WebP) an admin may upload to the wiki. Screenshots are best saved as WebP, up to about 120 kB.' },
  ]),
  // notifications on the phone app (push.ts)
  ...PUSH_SETTING_DEFS,

  // the phone launcher's releases are in a repository of their own (downloads.ts)
  ...group('downloads', [
    { key: 'downloads.androidRepo', label: 'Repozytorium launchera na Androida', labelEn: 'Android launcher repository', description: 'Repozytorium na GitHubie (właściciel/nazwa), z którego wydań serwer bierze plik APK i latest-android.yml: dla „Pobierz na Androida” i dla aktualizacji na telefonach. Gdy nie ma tam tych plików albo pole jest puste, serwer szuka ich w wydaniach zwykłego launchera. Prywatne repozytorium działa tylko wtedy, gdy RELEASES_TOKEN serwera ma do niego dostęp.', descriptionEn: 'The GitHub repository (owner/name) whose releases the server takes the APK and latest-android.yml from, for the Android download and for updates on phones. When the files are not there or the field is empty, the server looks in the regular launcher\'s releases. A private repository works only when the server\'s RELEASES_TOKEN can read it.', type: 'string', default: 'Slash3rss/SlashClient-android', maxLength: 140, pattern: '^[\\w-]+/[\\w.-]+$' },
  ]),

  // voting from the launcher's "Serwery" (serverVotes.ts): the list's API trusts this server's key
  ...group('servers', [
    { key: 'serverList.apiUrl', label: 'Adres API listy serwerów', labelEn: 'Server list API address', description: 'Dokąd serwer wysyła głosy graczy z launchera i skąd sprawdza, czy ktoś już dziś głosował (launcher bierze samą listę serwerów zawsze z api.slash3rss.dev). Gdy API listy stoi na tej samej maszynie, wpisz adres lokalny (np. http://127.0.0.1:3333): zapytania nie idą wtedy przez Cloudflare, które potrafi je zablokować.', type: 'url', default: 'https://api.slash3rss.dev', maxLength: 200 },
    { key: 'serverList.voteKey', label: 'Klucz głosowania z launchera', labelEn: 'Launcher voting key', description: 'Ten sam co SLASHCLIENT_VOTE_KEY na serwerze listy. Z nim gracze z połączonym kontem Minecraft głosują jednym kliknięciem w launcherze (bez captchy; limity jak na stronie: raz na 24 h na nick i na adres IP). Pusty: launcher otwiera stronę serwera na liście.', type: 'secret', default: '', maxLength: 200 },
    rate('security.serverVotesPerMinute', 'Głosy na serwery na minutę', 'Server votes per minute', 10, 'Na konto (głosowanie z launchera).'),
    rate('security.serverVoteChecksPerMinute', 'Sprawdzanie głosów na minutę', 'Vote checks per minute', 60, 'Na konto albo adres IP („Zagłosowano dziś” na liście serwerów w launcherze).'),
    // partner servers' animated icons (partnerIcons.ts): turned into one PNG strip on upload
    bytes('partners.iconBytes', 'Największa animowana ikona', 'Largest animated icon', ICON_SETTING_DEFAULTS.bytes, 'Plik GIF lub APNG wgrywany przez partnera albo admina jako ikona serwera.', 64 * 1024, 20 * MB),
    { key: 'partners.iconFrames', label: 'Klatki animowanej ikony', labelEn: 'Animated icon frames', description: 'Najwięcej klatek animowanej ikony serwera partnerskiego (dłuższe animacje są odrzucane).', type: 'int', default: ICON_SETTING_DEFAULTS.frames, min: 1, max: 128 },
    { key: 'partners.iconSide', label: 'Rozmiar animowanej ikony', labelEn: 'Animated icon size', description: 'Bok kwadratu, do którego serwer zmniejsza większe ikony (mniejszych nie powiększa). Gra rysuje ikonę 32×32.', type: 'int', default: ICON_SETTING_DEFAULTS.side, min: 16, max: 256, unit: 'px' },
    rate('partners.picturesPerMinute', 'Tła serwerów partnerskich na minutę', 'Partner backgrounds per minute', 240, 'Na adres IP: obrazki tła serwerów partnerskich (gra i strona zapamiętują je na długo).'),
    rate('partners.iconsPerMinute', 'Wgrywanie animowanych ikon na minutę', 'Animated icon uploads per minute', 6, 'Na konto: rozkładanie animacji na klatki obciąża serwer.'),
    { key: 'partners.aliases', label: 'Alternatywne adresy partnera', labelEn: 'Partner alternative addresses', description: 'Najwięcej innych adresów (domen, IP) jednego serwera partnerskiego, pod którymi gra też pokazuje go jako partnera.', type: 'int', default: ALIASES_DEFAULT, min: 1, max: 100 },
  ]),
];
