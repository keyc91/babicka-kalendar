// Jmeniny podle českého kalendáře, po měsících. Prázdné místo = ten den nikdo svátek nemá.
const JMENINY = [
  "|Karina|Radmila|Diana|Dalimil||Vilma|Čestmír|Vladan|Břetislav|Bohdana|Pravoslav|Edita|Radovan|Alice|Ctirad|Drahoslav|Vladislav|Doubravka|Ilona|Běla|Slavomír|Zdeněk|Milena|Miloš|Zora|Ingrid|Otýlie|Zdislava|Robin|Marika",
  "Hynek|Nela|Blažej|Jarmila|Dobromila|Vanda|Veronika|Milada|Apolena|Mojmír|Božena|Slavěna|Věnceslav|Valentýn|Jiřina|Ljuba|Miloslav|Gizela|Patrik|Oldřich|Lenka|Petr|Svatopluk|Matěj|Liliana|Dorota|Alexandr|Lumír|Horymír",
  "Bedřich|Anežka|Kamil|Stela|Kazimír|Miroslav|Tomáš|Gabriela|Františka|Viktorie|Anděla|Řehoř|Růžena|Rút a Matylda|Ida|Elena a Herbert|Vlastimil|Eduard|Josef|Světlana|Radek|Leona|Ivona|Gabriel|Marián|Emanuel|Dita|Soňa|Taťána|Arnošt|Kvido",
  "Hugo|Erika|Richard|Ivana|Miroslava|Vendula|Heřman a Hermína|Ema|Dušan|Darja|Izabela|Julius|Aleš|Vincenc|Anastázie|Irena|Rudolf|Valérie|Rostislav|Marcela|Alexandra|Evženie|Vojtěch|Jiří|Marek|Oto|Jaroslav|Vlastislav|Robert|Blahoslav",
  "|Zikmund|Alexej|Květoslav|Klaudie|Radoslav|Stanislav||Ctibor|Blažena|Svatava|Pankrác|Servác|Bonifác|Žofie|Přemysl|Aneta|Nataša|Ivo|Zbyšek|Monika|Emil|Vladimír|Jana|Viola|Filip|Valdemar|Vilém|Maxmilián|Ferdinand|Kamila",
  "Laura|Jarmil|Tamara|Dalibor|Dobroslav|Norbert|Iveta a Slavoj|Medard|Stanislava|Gita|Bruno|Antonie|Antonín|Roland|Vít|Zbyněk|Adolf|Milan|Leoš|Květa|Alois|Pavla|Zdeňka|Jan|Ivan|Adriana|Ladislav|Lubomír|Petr a Pavel|Šárka",
  "Jaroslava|Patricie|Radomír|Prokop|Cyril a Metoděj||Bohuslava|Nora|Drahoslava|Libuše a Amálie|Olga|Bořek|Markéta|Karolína|Jindřich|Luboš|Martina|Drahomíra|Čeněk|Ilja|Vítězslav|Magdaléna|Libor|Kristýna|Jakub|Anna|Věroslav|Viktor|Marta|Bořivoj|Ignác",
  "Oskar|Gustav|Miluše|Dominik|Kristián|Oldřiška|Lada|Soběslav|Roman|Vavřinec|Zuzana|Klára|Alena|Alan|Hana|Jáchym|Petra|Helena|Ludvík|Bernard|Johana|Bohuslav|Sandra|Bartoloměj|Radim|Luděk|Otakar|Augustýn|Evelína|Vladěna|Pavlína",
  "Linda a Samuel|Adéla|Bronislav|Jindřiška|Boris|Boleslav|Regína|Mariana|Daniela|Irma|Denisa|Marie|Lubor|Radka|Jolana|Ludmila|Naděžda|Kryštof|Zita|Oleg|Matouš|Darina|Berta|Jaromír|Zlata|Andrea|Jonáš|Václav|Michal|Jeroným",
  "Igor|Olivie a Oliver|Bohumil|František|Eliška|Hanuš|Justýna|Věra|Štefan a Sára|Marina|Andrej|Marcel|Renáta|Agáta|Tereza|Havel|Hedvika|Lukáš|Michaela|Vendelín|Brigita|Sabina|Teodor|Nina|Beáta|Erik|Šarlota a Zoe||Silvie|Tadeáš|Štěpánka",
  "Felix||Hubert|Karel|Miriam|Liběna|Saskie|Bohumír|Bohdan|Evžen|Martin|Benedikt|Tibor|Sáva|Leopold|Otmar|Mahulena|Romana|Alžběta|Nikola|Albert|Cecílie|Klement|Emílie|Kateřina|Artur|Xenie|René|Zina|Ondřej",
  "Iva|Blanka|Svatoslav|Barbora|Jitka|Mikuláš|Ambrož|Květoslava|Vratislav|Julie|Dana|Simona|Lucie|Lýdie|Radana a Radan|Albína|Daniel|Miloslav|Ester|Dagmar|Natálie|Šimon|Vlasta|Adam a Eva||Štěpán|Žaneta|Bohumila|Judita|David|Silvestr",
].map((m) => m.split('|'));

const SVATKY = {
  "1-1": "Nový rok", "5-1": "Svátek práce", "5-8": "Den vítězství",
  "7-5": "Den Cyrila a Metoděje", "7-6": "Den upálení Jana Husa",
  "9-28": "Den české státnosti", "10-28": "Den vzniku Československa",
  "11-17": "Den boje za svobodu a demokracii",
  "12-24": "Štědrý den", "12-25": "1. svátek vánoční", "12-26": "2. svátek vánoční",
};

function velikonocniNedele(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return new Date(y, Math.floor(n / 31) - 1, (n % 31) + 1);
}

function svatek(d) {
  const e = velikonocniNedele(d.getFullYear());
  const diff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - e) / 864e5);
  if (diff === -2) return "Velký pátek";
  if (diff === 1) return "Velikonoční pondělí";
  return SVATKY[`${d.getMonth() + 1}-${d.getDate()}`] || "";
}

const jmeniny = (d) => JMENINY[d.getMonth()][d.getDate() - 1] || "";
