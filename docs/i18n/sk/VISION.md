# Aftermath: vízia

<!-- TRANSLATION-NOTE (poznámka k prekladu): Zdroj je docs/VISION.md. Nepreložené: interný riadok TODO pre Martina a sekcia „Open questions for Martin“. Oslovenie: vykanie, ako na stránke Hexiles. Slovník: docs/i18n/GLOSSARY.md. -->

Aftermath je hra vo svete **Arbolis**. Arbolis je svet príbehu a zároveň jeho hlavné mesto, založené okolo základne Konzorcia. Hra sa odohráva vo štvrtej knihe o Arbolise a zdieľa kánon s románmi.

## Projekt v jednom odseku

Aftermath je hra odohrávajúca sa po tom, čo slnečná búrka vyradila elektrickú sieť. Prebudíte pochovanú semennú kapsulu, vyrastie z nej veža a vy premeníte okolitú krajinu na živú farmu, potom sa spojíte s ďalšími vežami. Hrá sa na skutočnej mape, po jednom skutočnom hexe (šesťuholníkovom poli), takže otázka, ktorú si stále kladie, je celkom konkrétna: *ako by toto miesto vyzeralo, keby tu ľudia žili dobre?*

<!-- TRANSLATION-NOTE: „hex“ ponechané ako herný termín, pri prvom výskyte vysvetlené. Sophia: ponechať „hex“ (vysvetlené pri prvom výskyte). -->

## Čo sa snažíme dosiahnuť

1. **Najprv urobiť dobrú hru.** Ak nebaví starať sa o miesto a sledovať, ako sa vracia k životu, nič iné nemá zmysel.
2. **Ukázať iný spôsob života na pôde.** Jedna stredne vysoká veža na farmu, s cieľom zastavať menej ako 5 % pôdy; zvyšok tvoria pestovateľské kruhy a lesná záhrada. Hra necháva ľudí zažiť to skôr, než sa o tom začnú hádať.
3. **Zostať blízko skutočnosti.** Veže, kesóny, kruh Agrokruh, hospodárenie s vodou: za každým stojí skutočný vzor alebo otvorený návrh. Tam, kde hra podvádza (kapsula, ktorá sa sama zakope a postaví), hovoríme to otvorene.
4. **Prispievať k otvoreným návrhom.** To, čo sa modeluje pre hru (CAD v Onshape), má byť užitočné pre ľudí, ktorí chcú postaviť skutočnú vec, počnúc malým kruhovým záhonom.

Povolenie podľa výkonu: návrh si právo byť postavený zaslúži tým, že preukáže výkon (zastavanosť, voda, jedlo, energia), nie papierovaním. Je to návrh, nie platné právo.

Pre koho to je: pre ľudí, ktorí chcú pomalú hru o starostlivosti o miesto, a pre ľudí, ktorí pracujú s pôdou, vodou alebo budovami a vedia nám povedať, v čom sa mýlime.

## Prečo to robíme

- **Väčšina príbehov o budúcnosti je o konci.** Kolaps, ústup alebo kupolové mesto odtrhnuté od prírody. My chceme príbeh o obnove: ľudia ako kľúčový druh, ktorý robí krajinu bohatšou tým, že v nej žije.
- **Hustota a divoká príroda nemusia byť nepriatelia.** Rozrastanie miest vydláždi ornú pôdu, monokultúra ju vyčerpáva. Veža, ktorá sa stará o dážď, čo na ňu spadne, a snaží sa nechať aspoň 95 % svojej pôdy nezastavaných, je tretia možnosť, ktorú stojí za to preskúmať.
- **Argumenty ľudí nehýbu, zážitky áno.** Môžete si prečítať, že na papieri by jeden hex mohol vypestovať veľkú časť jedla pre ľudí vo svojej veži. Je to iné, keď na ňom hospodárite a sledujete, čo sa stane.
- **Pravidlá by mali posudzovať výsledky, nie formy.** Povolenie podľa výkonu: na pôde môžete žiť, pokiaľ pôda podáva výkon (málo zastavaná, zvyšok produktívny alebo divoký, kontrolované v čase). Pozri [themes/open-design.md](themes/open-design.md) a [themes/stewardship.md](themes/stewardship.md).

## Zásady

- **Každá veža zodpovedá za svoje vlastné prostredie.** V rámci svojho kruhu je všetko jednoduché a sústredené okolo veže. Pôda sa buduje tak, aby zadržala viac dažďa, takže väčšina vody zostane tam, kde spadne. To, čo zostane, sa zhromažďuje smerom k veži, s drenážou pod zemou len tam, kde je potrebná, a vracia sa do záhonov. S odpadom sa nakladá na mieste. Väčšie krajinné celky formujú iba siete veží.
- **Živá krajina, nie betónové plochy.** Hexy zostávajú pôdou, záhradou a korunami stromov.
- **Útočisko, nie dobývanie.** Žiadna obrana proti vlnám, žiadny bojový cyklus. Vaše územie tvoria hexy, ktoré skutočne dosiahne vaša elektrina a starostlivosť, prepojené navzájom, nie farba, ktorú si nárokujete.
- **Preživší sú obyvatelia, nie jednotky.**
- **Úprimne o tom, čo je fikcia.** Koncepty označujeme ako koncepty a prototypy ako neotestované.
- **Štandardne otvorené.** Kód MIT, návrhy hardvéru CERN-OHL-S-2.0, príbeh, grafika a dokumenty CC BY-SA 4.0. Pozri README.

<!-- TRANSLATION-NOTE: „zastavaný“ pre „sealed“ (zapečatený). Alternatíva: „zapečatená pôda“ (EÚ termín). Sophia odporúča ponechať „zastavaný“; Martin rozhodol: ponechať „zastavaný“. -->

## Ako veža funguje

Návrh umiestňuje stredne vysoké veže do trhových záhrad, so systémami, ktoré sú spoločné, a nie prevádzkované byt po byte.

- **Energia:** solárne panely na streche a na fasáde.
- **Teplo a chlad:** jedno spoločné tepelné čerpadlo, ktoré má bežať najmä na solárne teplo a dopĺňať sa prebytočnou solárnou elektrinou. Udržiava spoločný chladiaci sklad a chladiareň a jeho odpadové teplo ohrieva vodu a saunu.
- **Voda:** Pôda sa buduje tak, aby zadržala viac dažďa, takže väčšina vody zostane tam, kde spadne. To, čo zostane, sa zhromažďuje smerom k veži a ukladá sa v jej nádrži.
- **Živiny:** moč a kompostované humanure sa vracajú do pestovateľských kruhov. Cieľom návrhu je asi 20 ľudí na hektár.

Toto je návrhový koncept. Zatiaľ nie je postavený ani zmeraný.

## Témy

Krátke stránky v [themes/](themes/): správcovstvo, útočisko, nie dobývanie, stromom podobné biotopy, odolnosť a semenné kapsuly, dlhá hra, otvorený dizajn.

## Príbeh, v skratke

Cyklický slnečný výron poznačí Utah a vyvolá globálnu geomagnetickú búrku. V posledných mesiacoch pred búrkou Konzorcium zakope desiatky tisíc prepravných kontajnerov vo zvislej polohe do Faradayových plášťov (kovových schránok, ktoré chránia elektroniku vo vnútri pred elektrickými prepätiami). Každý je semenná kapsula: vyhĺbi šachtu, odleje geopolymérový kesón okolo centrálneho stĺpa a postaví vežu ako silo, jedna rodina na poschodie. V hre zostáva Konzorcium dlho bez mena. V polovici sezóny hlavná základňa vypustí svoje satelity a mapa sa rozsvieti každou kapsulou, ktorá to prežila.

Ten istý svet rozprávajú romány o Arbolise; Aftermath sa odohráva vo štvrtej knihe a zdieľa ich kánon. Mesto Arbolis rastie okolo hlavnej základne Konzorcia, tej, ktorá vypúšťa satelity. Odkazy na romány pribudnú, keď budú ich stránky hotové.

## Plán

Bez dátumov, lebo by sme ich nestihli. V tomto poradí:

1. **Teraz: demo.** Vyhrabať sa z pivnice, počuť kapsulu, nájsť ju na mape, stavať (solárne panely, kopanie, zdvíhanie), obrábať kruh. Z väčšej časti hotové. Obrazovka Loop je skorý návrh a jej čísla nie sú konečné.
2. **Vrstva 0, domovský hex.** Prežiť vonku, zbierať v okolí, zachraňovať preživších, zásobovať stavebné fázy kapsuly, nasťahovať sa, osadiť kruh, opraviť rádiové spojenie.
3. **Vrstva 1, sieť.** Uplink odhalí ďalšie kapsuly. Mozog kapsuly sa presunie na susedný hex; dcérska veža beží na energiu materskej.
4. **Vrstva 2, vzducholode.** Frakcie, obchod, multiplayer ako ekonomika.

Popri tom: zverejniť CAD ako otvorené návrhy, keď budú dosť otestované na to, aby boli užitočné.

## Čo to nie je

- Nie je to hra na budovanie miest. Jedna veža na hex, zámerne.
- Nie je to survival strieľačka.
- Nie je to sľub, že tento dom môžete postaviť dnes. Vo väčšine Európy zatiaľ nemôžete. To je súčasť zmyslu.
