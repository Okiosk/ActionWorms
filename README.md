# Arcane Worms — duel de petits sorciers (Liero-like P2P)

Jeu d'action façon **Liero** jouable dans le navigateur, en multijoueur **Peer-to-Peer (WebRTC / PeerJS)** jusqu'à **8 joueurs**, avec des sorciers, des bâtons et des sorts.

## Jouer

1. **Créer une partie** : tu deviens l'hôte et tu obtiens un code (`liero-xxxxxx`) et un lien d'invitation.
2. **Rejoindre** : colle le code ou ouvre le lien partagé par l'hôte. On peut aussi rejoindre une partie déjà lancée.
3. Avant chaque apparition, choisis dans le **grimoire** un **sort principal** (clic gauche, celui qui fait les dégâts) et un **sort secondaire** (clic droit : utilitaire, contrôle, déplacement). Les derniers choix sont pré-sélectionnés : `Entrée` pour repartir.

Le jeu est entièrement en anglais (menus, sorts, HUD).

Aucun serveur de jeu : l'hôte simule la partie et l'envoie aux autres joueurs 60 fois par seconde. Chaque joueur prédit localement les mouvements de son propre sorcier, donc les déplacements restent fluides même avec de la latence.

## Contrôles

| Action | Touches |
|---|---|
| Se déplacer | `Q` / `D` (AZERTY), `A` / `D` (QWERTY) ou flèches |
| Sauter | `Z` (AZERTY), `W` (QWERTY), `Espace` ou flèche haut — maintenir pour sauter plus haut |
| Viser | Souris |
| Sort principal | Clic gauche ou `F` |
| Sort secondaire | Clic droit ou `R` |
| Grappin | `Shift` ou `E` (maintenir) — `Z` / `S` pour monter / descendre, relâcher pour l'effet fronde |
| Son | `M` |
| Menu pause | `Échap` |

## Modes et options (choisis par l'hôte)

- **Brawl** (chacun pour soi), **Teams** (Red contre Blue, pas de tir ami) ou **Hill** (rester seul dans la zone centrale).
- 8 cartes générées avec aperçu exact dans le salon (bouton « New map » pour une variante).
- Points de vie (50 / 100 / 200) et dégâts (×½ / ×1 / ×2).
- **Mutateurs** : des cartes à activer ou désactiver d'un clic (« Surprise me » en active 3 au hasard). Les mutateurs actifs sont rappelés en jeu sous l'objectif.

| Mutateur | Effet |
|---|---|
| 🌙 Moon gravity | Sauts immenses, chutes lentes |
| ⚡ Turbo | Sorciers 50 % plus rapides |
| 🦘 Super jumps | Des bonds de kangourou |
| 🪢 Endless rope | Le grappin s'accroche à n'importe quelle distance |
| 💥 Mega blasts | Cratères et souffles ×2 |
| ⏩ Frenzy | Les sorts se relancent 2,5 fois plus vite |
| 🧛 Vampirism | Chaque dégât infligé soigne de moitié |
| ❤️ Regeneration | +3 PV par seconde |
| 🎱 Ricochets | Tous les sorts rebondissent 3 fois avant d'exploser |
| 🎲 Random spells | Après chaque lancer, ce sort est remplacé par un sort au hasard du même type |
| 💣 Martyrs | Les sorciers explosent en mourant |
| 👻 Ghosts | Ennemis invisibles, sauf quand ils lancent un sort ou sont touchés |
| 🌬️ Storm | Un vent qui tourne pousse les sorts et les sorciers en l'air |
| 🌋 Rising lava | Après 30 s, la lave monte du fond de la carte |
| 💰 Open Grimoire | Tous les sorts sont gratuits |
| 🛡️ No self-damage | Ses propres sorts ne blessent pas |
| 🚫 No acid or lava | L'acide disparaît, la lave devient de l'eau |

## Cartes

| Carte | Ambiance |
|---|---|
| 💎 Caves | Cavernes organiques, lacs souterrains, filons de cristal |
| 🌋 Volcano | Lac de lave, cône à percer jusqu'à la cheminée de magma, ponts de bois inflammables |
| 🌳 Forest | Arbres géants, rivière, terriers, champignons-trampolines |
| 🏰 Citadel | Deux châteaux symétriques, douves, pont-levis, salles au trésor |
| 🏔️ Glacier | Pentes de glace glissantes, lacs gelés, grottes de glace |
| ☁️ Archipelago | Îles flottantes au-dessus de l'océan |
| 🏜️ Pyramid | Dunes qui s'effondrent dans les grottes, pyramide au tombeau piégé, oasis |
| ⛏️ Mine | Galeries étayées sur 4 niveaux, barils de poudre, filons de cristal |

## Matériaux

| Matériau | Effet |
|---|---|
| Terre | Destructible |
| Roche | Indestructible |
| 🧪 Acide | Liquide qui **ronge** les sorciers qui y tombent, et dissout lentement la terre, le sable et le bois autour de lui |
| 🧊 Glace | Destructible et **glissante** |
| 💧 Eau | Ralentit tout, on y nage (saut pour en sortir), éteint le feu ; le Frost Orb la gèle |
| 🌋 Lave | Liquide épais qui **enflamme** et blesse ; brûle le bois, fait fondre la glace |
| 🖤 Obsidienne | Se forme quand la lave touche l'eau (avec un nuage de vapeur) ; destructible |
| 💎 Cristal | Destructible ; le faire exploser **rapporte de l'or** |
| 🪵 Bois | Résiste aux explosions, mais les sorts de **feu** le brûlent entièrement |
| 🍄 Champignon | Trampoline : fait rebondir les sorciers (saut = plus haut) et renvoie les sorts |
| 🏖️ Sable | Destructible ; **s'écoule** quand plus rien ne le tient (il forme des tas, s'enfonce dans les liquides) |
| 🧨 Poudre explosive | Destructible ; une explosion ou une flamme la fait **sauter en chaîne** |

### Écoulements

Le sable, l'eau, l'acide et la lave **s'écoulent vraiment** : un trou sous un lac le vide en cascade, une dune percée s'effondre grain par grain, l'acide creuse peu à peu son chemin et la lave avance lentement. Les liquides se rangent par densité (eau < acide < lave), et le sable coule au fond de tout.

Côté réseau, rien de plus ne transite : la simulation est **déterministe** (entiers seulement, pas de hasard du navigateur, ordre de calcul fixe) et avance d'exactement un pas par tick de l'hôte, chez l'hôte comme chez chaque joueur, juste après les explosions de ce tick. Chaque seconde, l'hôte envoie une empreinte du terrain ; si un joueur ne trouve pas la même, il redemande une copie du terrain à l'hôte. Les joueurs qui arrivent en cours de partie reçoivent aussi cet état.

Côté performances, la carte est découpée en blocs de 32×32 pixels et seuls les blocs où quelque chose bouge sont calculés : un lac au repos ne coûte rien. En pleine inondation, un pas prend moins d'une milliseconde en moyenne.

## Graphismes

Le terrain est simulé pixel par pixel (destructions précises, identiques chez tous les joueurs), mais il est **affiché en rendu lisse** par le GPU (WebGL2) : contours arrondis et anti-aliasés, textures procédurales sans pixels visibles, contour sombre et lumière sur les surfaces. Seules les zones détruites sont renvoyées à la carte graphique, donc les explosions ne coûtent presque rien.

Sans carte graphique (rendu logiciel) ou sans WebGL2, le jeu passe automatiquement en rendu « pixel ». Le choix peut être forcé dans le menu pause (`Échap` → Graphismes).

Les sorciers sont des personnages peints et animés : repos, course, saut, coup de bâton au lancer, recul quand ils sont touchés, chute à la mort. La robe prend la couleur du joueur. Les sorts et explosions utilisent des sprites de particules lumineux, et le grimoire affiche une icône peinte pour chaque sort.

Le sang gicle dans la direction du coup. Il tache tous les matériaux solides, roche comprise, et coule le long des murs. Les taches disparaissent avec le terrain détruit.

Pour le ressenti (« juice ») :
- **Caméra** : elle secoue avec les explosions proches et les coups reçus, recule quand tu lances un sort et regarde un peu dans la direction visée. Les secousses se désactivent dans le menu pause.
- **Sorciers** : ils s'écrasent à l'atterrissage, s'étirent au saut, flashent en blanc quand ils sont touchés et soulèvent de la poussière en courant.
- **Chiffres flottants** : dégâts, soins, or gagné et « K.O. ! ».
- **Effets d'écran** : bords rouges quand tu es touché, pulsation rouge quand ta vie est basse, éclair lumineux pour les grosses explosions.
- **Annonces** : « Eliminated! », puis « Double kill! », « Triple kill! »… quand tu enchaînes les éliminations.

L'interface (menus, salon, grimoire, HUD) est habillée en **bois fantasy pixel art** : panneaux suspendus à des chaînes, boutons, plaques sombres, barre de vie en forme de dragon, barre de recharge, bougies, orbes de feu et de glace pour les équipes, coins de sélection animés. Tout est découpé dans le pack « UI Bundle Free » et agrandi par paliers entiers pour garder des pixels nets. Le texte utilise la police pixel Pixelify Sans, fournie avec le jeu.

Les auteurs et licences des images sont listés dans [CREDITS.md](CREDITS.md).

## Sorts

26 sorts, chacun avec un effet unique, rangés en deux familles. Chaque sorcier part avec **un sort principal et un sort secondaire**, chacun avec son propre délai (pas de munitions ni de rechargement). Trois sorts de chaque famille sont **gratuits**. On gagne de l'or en éliminant des sorciers (+75) et en mourant (+25) ; le prix des deux sorts s'additionne.

### Sorts principaux — clic gauche (ceux qui tuent)

| Sort | Prix | Effet |
|---|---|---|
| 🔥 Fireball | gratuit | Projectile explosif polyvalent, brûle le bois |
| 🐸 Kamikaze Toads | gratuit | 3 crapauds qui sautillent vers l'ennemi le plus proche et explosent à son contact |
| 🪃 Bewitched Chakram | gratuit | Revient vers son lanceur, touche à l'aller et au retour |
| 🐉 Dragon's Breath | 75 | Flammes continues qui **enflamment** la cible (dégâts sur 3 s) |
| 🪨 Rune Trap | 100 | Piège collé au sol, explose à l'approche |
| 🥔 Hot Potato | 100 | Colle au premier sorcier touché, **saute sur quiconque il touche**, explose 4 s après la première prise |
| 🩸 Scarlet Leech | 125 | **Soigne** le lanceur des dégâts infligés |
| 🎭 Trapped Double | 125 | Un **faux toi** qui marche, attire les sorts à tête chercheuse et explose si on l'approche |
| ⭐ Star Comet | 150 | Se divise en 6 éclats explosifs |
| 👻 Stalking Wisp | 200 | Poursuit l'ennemi le plus proche |
| ⚡ Lightning Hands | 275 | Maintenir le clic : **arcs électriques** continus qui électrocutent et soulèvent les sorciers devant soi |
| ☄️ Meteor Shower | 300 | Marque une cible, des **météores tombent du ciel** |
| 🔱 Divine Bolt | 350 | Rayon qui traverse terre et roche |
| 🕳️ Void Singularity | 400 | Trou noir qui **aspire** les ennemis |

### Sorts secondaires — clic droit (utilitaires, peu ou pas de dégâts)

| Sort | Prix | Effet |
|---|---|---|
| 🧱 Earth Rampart | gratuit | **Crée de la terre** : bouche un tunnel, construit un abri |
| 🔀 Swap Orb | gratuit | Si l'orbe touche un sorcier, vous **échangez vos places** |
| 🌀 Translocation | gratuit | **Téléporte** le lanceur là où l'orbe s'arrête |
| 🍺 Drunken Draught | 100 | 6 s de **commandes gauche/droite inversées** et de visée qui tangue |
| 🫧 Prank Bubble | 125 | La cible s'envole dans une **bulle** pendant 3 s |
| 🌀 Twin Portals | 150 | Deux portails liés : **tout ce qui entre dans l'un sort de l'autre** (sorciers et sorts), 25 s |
| 🐑 Sheepify | 175 | Transforme la cible en **mouton** 6 s : ni sort ni grappin |
| ☠️ Plague Flask | 175 | Libère un **nuage toxique** qui se répand dans les galeries puis se dissipe (7 s) |
| 🌪️ Tornado | 175 | Tourbillon qui roule au sol, **aspire et transporte** les sorciers puis les projette |
| 🪐 Gravity Anomaly | 200 | Zone où **la gravité s'inverse** pendant 6 s |
| ❄️ Frost Orb | 225 | **Gèle** les sorciers proches 3 s, transforme l'eau en glace |
| 🛡️ Mirror Aegis | 250 | Bouclier de 2,5 s qui **renvoie** les sorts ennemis… et les éclairs |

## Développement

```bash
npm install
npm run dev     # serveur local
npm run build   # vérification TypeScript + build de production dans dist/
```

Ouvre l'URL locale dans plusieurs onglets pour tester le multijoueur. Le déploiement sur GitHub Pages se fait automatiquement à chaque push sur `main` (`.github/workflows/deploy.yml`).

### Organisation du code

- `src/engine/Game.ts` — boucle de jeu, logique hôte/client, réseau
- `src/engine/GameRenderer.ts` — rendu 2D/WebGL, caméra, effets visuels et indicateurs hors-écran
- `src/engine/Worm.ts`, `NinjaRope.ts`, `Projectile.ts` — physique du sorcier, du grappin et des sorts
- `src/engine/Sprites.ts` — sprites peints : sorcier animé (recoloré par joueur), particules, icônes
- `src/engine/Particles.ts` — particules : sang, fumée, flammes, étincelles, explosions
- `src/engine/GasCloud.ts`, `ForceLightning.ts` — nuage toxique et arcs électriques
- `src/engine/Mutators.ts` — liste des mutateurs et règles qui en découlent
- `src/engine/Env.ts` — forces du monde partagées (anomalies de gravité, vent)
- `src/engine/Terrain.ts` — terrain destructible multi-matériaux (et rendu pixel de secours)
- `src/engine/Fluids.ts` — écoulement du sable et des liquides (automate déterministe, synchronisé par ticks)
- `src/engine/TerrainGL.ts` — rendu lisse du terrain en WebGL2 (shader)
- `src/engine/MapGenerator.ts` — génération des 8 cartes
- `src/net/` — connexion PeerJS et format des messages
- `src/ui/` — menus et salon, HUD, grimoire
- `src/weapons/WeaponRegistry.ts` — réglages des sorts
- `src/assets/` — images et police (voir [CREDITS.md](CREDITS.md)) ; `src/assets/ui/` = pièces de l'interface
- `tools/extract-ui.py` — redécoupe les pièces d'interface à partir des planches du pack
