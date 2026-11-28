# Route Monitor v3.4 - denní reporty z osobního Gmailu

Odesílatel: {{GMAIL_USER}}

Příjemce: {{REPORT_TO}}

Souhrny: každý den v **8:00, Europe/Prague**, za **aktuální den 00:00–08:00**, samostatně za každé depo včetně vratek. Bez upozornění na jednotlivé vratky a ve výchozím nastavení bez SPZ. Vratky, QR a ostatní funkce z v3.3 zůstávají zachované.

Tento balíček je připravený a lokálně otestovaný. Gmail není připojený a žádný skutečný e-mail nebyl odeslán.

## 1. Přístup ke Gmailu

1. Přihlaste se ke svému osobnímu Google účtu a zapněte dvoufázové ověření.
2. V nastavení účtu otevřete **Hesla aplikací**: https://myaccount.google.com/apppasswords
3. Vytvořte samostatné heslo aplikace s názvem například Route Monitor. Google vygeneruje šestnáctimístný údaj.
4. Tento údaj nevkládejte do chatu, GitHubu ani do běžného nastavení aplikace. Běžné heslo Google účtu nepoužívejte. Heslo aplikace se vloží do Secret Manageru až v následujícím kroku.

Google doporučuje připojení přes OAuth / Přihlášení přes Google. Tato jednoduchá serverová varianta používá heslo aplikace a je použitelná pouze tehdy, pokud ho váš účet dovoluje. U pokročilé ochrany nebo některých nastavení dvoufázového ověření nemusí být dostupné. V takovém případě nevypínejte ochranu účtu; je potřeba doplnit variantu OAuth. Po změně hlavního hesla Google hesla aplikací ruší, takže je nutné vytvořit a uložit nové.

## 2. Nasazení serveru Firebase

Rozbalte `route-monitor-v3.4-firebase.zip` do nové místní složky. Zachovejte podsložku `functions`. Potřebujete Node.js 22, Firebase CLI, oprávnění ke stávajícímu projektu a aktivní služby Cloud Functions/Cloud Scheduler (obvykle tarif Blaze). Čas odeslání řídí server i při vypnutém počítači nebo zavřeném prohlížeči.

V terminálu ve složce balíčku:

```powershell
npm --prefix functions install
firebase login
firebase functions:secrets:set GMAIL_REPORT_USER --project route-monitor-4c0aa
```

Do výzvy posledního příkazu zadejte **{{GMAIL_USER}}**.

```powershell
firebase functions:secrets:set GMAIL_REPORT_TO --project route-monitor-4c0aa
```

Do výzvy zadejte **{{REPORT_TO}}**. Více příjemců lze případně oddělit čárkou; každý z nich dostane reporty všech dep.

```powershell
firebase functions:secrets:set GMAIL_REPORT_APP_PASSWORD --project route-monitor-4c0aa
```

Do této výzvy vložte vytvořené **heslo aplikace**, nikoli běžné heslo Google účtu. Heslo neuvádějte přímo jako argument příkazu.

Pokud zatím nebyly nasazeny vratky a pravidla z v3.3, nasaďte je spolu s Gmailem:

```powershell
firebase deploy --only firestore:rules,functions:ensureReturnQr,functions:getReturnRoutes,functions:recordReturn,functions:dailyGmailReport --project route-monitor-4c0aa
```

Pokud vratky v3.3 již fungují a pravidla se od té doby neměnila, stačí:

```powershell
firebase deploy --only functions:dailyGmailReport --project route-monitor-4c0aa
```

Neměňte Firebase projekt a neprovádějte migraci původních tras. Přiložená pravidla jsou shodná s v3.3; jestli je firemní IT v produkci dále upravilo, zachovejte jeho úpravy. `manageUser` zůstává ve zdroji zachovaný a cílené příkazy jej nemění. V3.4 nepoužívá Teams webhook; starý zdroj Teams je ponechaný jen pro kompatibilitu, tuto funkci nenasazujte.

## 3. Nahrání aplikace a zapnutí

1. Rozbalte `route-monitor-v3.4-github.zip` a nahrajte všechny jeho soubory do kořene větve `main` repozitáře `ppribilinec/route-monitor`. Balíček nemá podsložky.
2. Po zveřejnění Pages otevřete https://ppribilinec.github.io/route-monitor/ a obnovte stránku přes Ctrl+F5. V záhlaví musí být **v3.4**.
3. Jako administrátor otevřete **Nastavení → Denní report e-mailem přes Gmail**.
4. Ponechte vypnuté SPZ, zapněte denní souhrny e-mailem a uložte. Zapínejte až po úspěšném nasazení serveru a nastavení všech tří tajných hodnot.
5. Uložení nejprve vypne původní `settings/reporting.enabled` pro Teams a poté uloží samostatné `settings/gmailReporting`. Když druhý zápis selže, Teams zůstane vypnutý. Pokud byla stará funkce Teams dříve skutečně nasazená, lze ji po této změně také odebrat:

```powershell
firebase functions:delete dailyTeamsReport --region europe-west1 --project route-monitor-4c0aa
```

Předchozí kroky nic automaticky neposílají. První plánované odeslání proběhne při nejbližším denním běhu v 8:00. Po nasazení ověřte složku Odeslané v Gmailu, doručenou poštu a spam příjemce a případně stav `reportRuns/gmail_...` ve Firebase. Přijetí zprávy SMTP serverem není záruka doručení do firemní schránky; firemní filtrování může zprávu odmítnout nebo přesunout do karantény.

## Bezpečnost a provoz

- Osobní Gmail technicky nepotřebuje oprávnění k firemnímu Outlooku ani povolení Teams webhooku. Odesílání firemních provozních údajů přes osobní účet však stále musí odpovídat pravidlům firmy. V Gmailu mohou zůstat kopie ve složce Odeslané; samotné vynechání SPZ neodstraní všechny provozní informace z reportu.
- Heslo aplikace není jednorázový klíč pro jeden report. Chraňte ho jako přístupový údaj ke Gmailu. Je uložené pouze v Secret Manageru a funkce ho nepředává do prohlížeče ani nezapisuje do logů. Při úniku ho zrušte v účtu Google, vytvořte nové, uložte do stejného secretu a přenasadťe `dailyGmailReport`.
- SMTP spojení používá `smtp.gmail.com:465` s TLS a ověřováním certifikátu. Serverové logy obsahují jen počty výsledků, nikoli heslo, adresy nebo těla zpráv. Transport neotevírá soubory ani nestahuje externí přílohy.
- Ztracená odpověď po odesílání vede ke stavu `uncertain`; částečné přijetí příjemců ke stavu `partial`. Takové zprávy se automaticky znovu neposílají, aby nevznikaly slepé duplicity. Správce nejprve zkontroluje Gmail a příjemce. Stav `sending` po přerušení funkce také vyžaduje ověření. Jednoznačné odmítnutí přihlášení/adresy má stav `failed` a může být zopakováno plánovačem.
- Gmail má limity odesílání a může blokovat neobvyklé přihlášení. Toto není služba s garantovaným doručením nebo SLA. Při velkém počtu dep/příjemců je vhodnější schválená služba pro transakční e-mail.
- V lokálních testech byla ověřena tvorba české MIME zprávy skutečnou knihovnou Nodemailer, validace adres, ochrana přístupových údajů v sestavené zprávě, chování při přijetí/odmítnutí/ztracené odpovědi i zachování původních funkcí. Připojení k vašemu Gmailu, produkční Firebase a skutečné doručování nebyly testované.

Oficiální podklady: https://support.google.com/accounts/answer/185833?hl=cs ; https://developers.google.com/workspace/gmail/imap/imap-smtp
