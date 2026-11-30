# CyberScribeNote

Application de prise de notes **100 % locale**, offline-first, avec IA via [Ollama](https://ollama.com), compagnon pixel **Scribe**, skills de conception de notes et design pastel minimaliste.

Dépôt : [github.com/nico2511/CyberScribeNote](https://github.com/nico2511/CyberScribeNote)  
Releases : [Releases](https://github.com/nico2511/CyberScribeNote/releases)

Basé sur le plan [CyberScribe Notes](Docs/CyberScribe_Notes_Plan.md) et inspiré de [CyberScribe](https://github.com/nico2511/CyberScribe) pour la partie vocale.

![CyberScribeNote — éditeur, vault et compagnon IA](Docs/sc.jpg)

## Fonctionnalités (v0.6.x)

### Vague 3 — affinages Compagnon et recherche

- **Enchaîner** sur un plan multi-skills **séquentiel** + **Tout appliquer** quand plusieurs propositions sont prêtes
- **Désambiguïsation** des sélections multiples (choix de l’occurrence avec extrait)
- **Correction orthographique** automatique par **patchs ciblés** (sans réécriture globale de la note)
- **Demander à Scribe sur le vault** depuis `Ctrl+T` : synthèse ancrée sur les notes trouvées, sources cliquables, menu **Appliquer ▾** inchangé

### Parcours éditeur (vagues UX 1–2)

- **Palette Scribe** `Ctrl+K` : une seule palette — 19 skills regroupés en 4 intentions + routeur Cerveau + prompt libre
- **Mode focus** `Ctrl+.` : masque les panneaux latéraux pour écrire sans distraction
- **Recherche rapide** `Ctrl+T` : navigation clavier `↑` / `↓` / `Entrée`, notes récentes, bascule **Texte** / **Sémantique RAG**, **Demander à Scribe sur le vault** (`Ctrl+Entrée` sur les résultats)
- **Wikiliens** : `Ctrl+clic` sur `[[note]]` pour ouvrir ou créer ; autocomplétion `[[` dans l’éditeur
- **Barre flottante sur sélection** : Reformuler, Corriger, Raccourcir, ✦ Demander…, gras / italique / lien
- **Panneau Compagnon** latéral ancré : repliable, redimensionnable ; onglets **Propositions** (sources RAG sous chaque suggestion), **Contexte** (notes proches, rétroliens), **Historique IA** ; trois favoris + « Tous les skills » ; réglages compagnon dans `Ctrl+,`
- **Itération et destinations** : **Ajuster…** (jusqu’à 2 tours ancrés), menu **Appliquer ▾** (Remplacer / Au curseur / En fin / Nouvelle note liée avec wikilien retour), rebasage par paragraphe, streaming annulable, **pastille IA unifiée** (modèle · `num_ctx` effectif · état)
- **Ponts** : choix du dossier à l’import MarkItDown + actions post-import ; commandes vocales « Scribe, … » qui respectent la sélection active

- Vault Markdown configurable (défaut `Documents/CyberScribeNote/vault` — changeable dans Réglages)
- **TXT → MD** : conversion des `.txt` / `.text` puis **suppression de la source** (notification) ; le jumeau suit les déplacements
- Supprimer une note `.md` **supprime aussi** le `.txt` / `.text` jumeau
- **Historique local** (snapshots, restauration) — clé SHA256 + migration lazy ; dossier `.history` masqué
- Arborescence : dossiers **repliés par défaut**, suppression dossiers vides, **renommage**, **glisser via poignée ⠿**
- Splash de bienvenue + **wizard Ollama** au premier lancement (install / démarrer / tirer un modèle)
- **Éditeur TipTap WYSIWYG** + menu contextuel, outline / TOC, wikilinks `[[Note]]`
- Frontmatter YAML : tags, date `updated` à la sauvegarde
- Thèmes **Light Pastel** / **Dark Pastel** + icône app Scribe
- Recherche rapide **Ctrl+T** (texte + sémantique RAG, clavier complet)
- **Compagnon IA** ancré + menu **IA ▾** (résumer / reformuler / corriger / traduire / skills)
- **Pastille statut IA** : modèle actif, fenêtre `num_ctx` lue depuis Ollama, état honnête (Prêt / Réflexion / Génération / Hors ligne) ; troncature avant envoi calibrée sur ce `num_ctx` (plus de seuil fixe arbitraire)
- **19 skills** de conception avec modes explicites (`transform`, `derive`, `format`, `generate`) — catalogue complet pour le routeur, panneau « Skills rapides » (neuf entrées `inMenu`) — [Docs/Scribe_Cerveau_Skills.md](Docs/Scribe_Cerveau_Skills.md)
- **Aperçu systématique** : toute proposition IA (menu, skill ou prompt) s’affiche avant application ; cible = sélection ou note entière ; sélections ambiguës refusées ; notes sources RAG listées sous la proposition
- **Pipeline Ollama** : appels unifiés sur `/api/chat` (`system` / `user` avec balises `<note>` / `<contexte_rag>` pour limiter l’injection de prompt) ; streaming annulable avec **timeout par fragment** ; taille de contexte `num_ctx` par paliers (8k / 16k / 32k, plafonnée via `/api/show`) ; erreurs HTTP Ollama explicites ; modèles d’embedding exclus de la liste des modèles de chat
- **RAG v3** (hors vault) : chunking structuré par titres Markdown (fil d’Ariane, blocs de code préservés, découpe UTF-8 sûre) ; embeddings batch via `/api/embed` (fallback `/api/embeddings`) avec préfixes `search_document:` / `search_query:` pour `nomic-embed-text` ; index `Documents/CyberScribeNote/rag-index/<sha256>/index.json` mis à jour incrémentalement (écriture / renommage / suppression de note) ; recherche hybride **BM25 + cosinus** fusionnée par **RRF** avec dédoublonnage — **première montée v3 : ré-indexer le vault** (l’ancien `.rag/index.json` dans le vault n’est plus utilisé)
- **Scribe** : tips, plans multi-skills (cerveau) et analyse de sélection ; dictée dans le prompt custom
- **Cerveau** : routeur de skills combinables hors menu IA ▾
- Correction typo locale + Ollama / RAG optionnel
- Panneau **Réglages** (Ctrl+,) : vault, sync TXT, historique, Ollama, voix (sidecar vs Python), mises à jour
- **Vérification de release** : au démarrage (option), toast « Nouvelle version » + lien GitHub. Téléchargement manuel du zip, pas d'installation automatique
- Images à la position du curseur (`_media/` par note)
- **Dictée PTT** : sidecar `voice_worker.exe` (priorité, VAD Silero inclus) ou Python — le sidecar **n’est pas** dans le zip de release (asset séparé ou build local)
- Single-instance · Export `.md` · Import multi `.txt` · Import documents (PDF/Office/HTML → MD via [MarkItDown](https://github.com/microsoft/markitdown))
- Durcissement sécurité Tauri (sanitize Markdown, IPC `.md`, asset scope vault, SSRF)

## Téléchargement (Windows)

Sur la [page Releases](https://github.com/nico2511/CyberScribeNote/releases) :

| Asset | Contenu |
|-------|---------|
| **`CyberScribeNote-win.zip`** (recommandé) | `cyberscribe-note.exe` + `tools/` (MarkItDown : script + `requirements-markitdown.txt`) — dézipper, lancer l’app |
| **`SHA256SUMS.txt`** | Empreinte SHA-256 du zip publié avec chaque release (vérifier le téléchargement) |
| `cyberscribe-note.exe` seul | Même binaire que dans le zip |
| `voice_worker.exe` | Sidecar vocal (~190 Mo), **non inclus dans le zip v0.6.x** — télécharger l’asset séparé sur la release ou builder (`voice/build_sidecar.ps1`) et placer **dans le même dossier** que l’app |

Pas d’installeur NSIS (`.exe` / `.msi`) : `bundle.active` est `false` ; le workflow release ne publie que le zip, `SHA256SUMS.txt` et les assets attachés manuellement (ex. sidecar). Binaire **non signé** → SmartScreen possible.

- Les **modèles Whisper** se téléchargent au premier usage dans `Documents/CyberScribeNote/models/`.
- **Import PDF/Office** : Python 3.10+ + **Réglages → Import documents → Installer MarkItDown** (le dossier `tools/` doit rester à côté de l’exe).
- Linux / macOS : pas de binaire prêt pour l’instant (build source + Python pour la voix).
- Le worker est local (stdin/stdout, pas de serveur ouvert).

### Mises à jour

Il n'y a pas d'installeur ni d'updater signé (`bundle.active` est `false`, pas de `tauri-plugin-updater`). L'application **détecte** seulement une release GitHub plus récente :

1. Après le splash / l'assistant (si **Réglages → Mise à jour → Vérifier les mises à jour au démarrage**, activé par défaut), un appel en arrière-plan lit l'API publique `releases/latest` (timeout court). Hors ligne ou si GitHub ne répond pas, l'échec est silencieux et le démarrage n'est pas bloqué.
2. Si le tag (semver, préfixe `v` retiré) est plus récent que la version embarquée, un bandeau propose **Ouvrir la release** et **Plus tard**.
3. **Plus tard** enregistre dans `Documents/CyberScribeNote/config.json` un report de **7 jours** pour cette version seulement (`updateSnoozeUntil`, `updateSnoozeVersion`). Le contrôle réseau a quand même lieu ; seul l'avis est masqué. Une version différente réaffiche l'avis. Fermer le bandeau (✕) le cache jusqu'au prochain lancement, sans report. Ouvrir la release ne reporte pas l'avis.
4. **Réglages → Mise à jour** affiche la version actuelle, la dernière vérification, **Vérifier maintenant**, le lien de release et le zip `CyberScribeNote-win.zip` s'il est publié.
5. Les brouillons et préversions (`-rc`, `-beta`, case prerelease) sont ignorés.

Le zip reste à remplacer à la main. Il n'est pas signé : Windows SmartScreen peut s'afficher.

## Soutenir / dons

Si le projet vous est utile, vous pouvez soutenir via Bitcoin (BTC) :

```
bc1pt20cczcmvukrny4pru3x2nc522tk2sectlu22d42q2ltyau7t66suh6kqx
```

(Adresse également affichée dans Réglages.)

## Prérequis (dev)

- [Node.js](https://nodejs.org/) 18+
- [Rust](https://www.rust-lang.org/tools/install)
- [Python 3.10+](https://www.python.org/) (si pas de sidecar)
- [Ollama](https://ollama.com) (optionnel, IA / RAG)

### Dépendances vocales

**Option A — Sidecar (recommandé pour les utilisateurs)**  
Télécharger le zip de release, ou builder (voir aussi **Build** ci-dessous) :

```powershell
.\voice\build_sidecar.ps1
```

Produit `voice/voice_worker.exe` (+ copie sous `src-tauri/binaries/`). L’app le préfère à Python.

**Option B — Python (dev)**  
```bash
pip install -r voice/requirements.txt
```
Ou via l’app : **Réglages → Voix → Installer dépendances (pip)** (uniquement en mode Python).

Logs worker : `Documents/CyberScribeNote/voice_worker.log`.

### Import documents (MarkItDown)

Conversion PDF / Word / PowerPoint / Excel / HTML / EPUB → note `.md` (bouton **Doc** dans la barre latérale).

```bash
pip install -r tools/requirements-markitdown.txt
```

Ou via l’app : **Réglages → Import documents → Installer MarkItDown (pip)** (Python 3.10+ requis).

## Démarrage

```bash
npm install
npm run tauri dev
```

## Tests

```bash
npm test
cd src-tauri && cargo test
```

## Build

Windows (scripts npm) :

```bash
# Exécutable Tauri seul (partie app du pipeline release CI)
npm run release:win

# App + sidecar vocal (build_sidecar.ps1 après tauri build)
npm run release:win:voice
```

Équivalent manuel : `npm run tauri build` puis, pour le sidecar, `.\voice\build_sidecar.ps1`.

Sortie app : `src-tauri/target/release/cyberscribe-note.exe`  
Le zip `CyberScribeNote-win.zip` et `SHA256SUMS.txt` sont produits par le workflow release (tag `v*`), pas par ces scripts npm seuls.

*(Bundle / installateur NSIS volontairement désactivé — `bundle.active: false`.)*

## Troubleshooting

### Voix / « Scribe, … »
1. Réglages → Voix : vérifier le **mode** (Sidecar .exe ou Python).
2. **Appliquer la config voix**, attendre « Dictée prête » / modèle chargé.
3. PTT : hotkey → parler → rappuyer. Commandes **pendant** l’enregistrement.
4. Prompt custom : focus le champ Compagnon, puis dictez.
5. Si échec : `Documents/CyberScribeNote/voice_worker.log`.

### Sync TXT qui recrée une note
- Supprimer la note **depuis l’app** : le `.txt` jumeau part avec. Sinon le sync recrée le `.md`.

### Glisser-déposer notes
- Poignée **⠿** → déposer sur un dossier (ou « racine »).

### Enrichir un lien GitHub
- Skill **Lien** : README brut via `raw.githubusercontent.com`.

### Ollama
- Réglages → démarrer / tirer un modèle de **chat** (les modèles d’embedding n’apparaissent pas dans cette liste). RAG : aussi `nomic-embed-text`, puis **Indexer / réindexer le vault** (index v3 hors vault sous `Documents/CyberScribeNote/rag-index/`).
- Au démarrage, l’app relance Ollama s’il est arrêté (sous Windows : app tray `Ollama.exe` ; `ollama serve` seulement si le CLI est seul).
- Chemin des modèles : géré par Ollama (`OLLAMA_MODELS` + sous Windows *Settings → Model location*). CyberScribe ne stocke pas les LLM ; ne lance pas tray + `serve` en même temps.

## Stack

| Couche | Technologie |
|--------|-------------|
| Desktop | Tauri 2 (+ single-instance) |
| Frontend | Svelte 5 + TypeScript + Tailwind CSS 4 + TipTap |
| Backend | Rust (FS vault, Ollama HTTP, RAG, fetch web) |
| Voix | Sidecar PyInstaller ou Python (`faster-whisper`), PTT |
| Stockage | Fichiers `.md` + médias + `.history` local |

## Roadmap

1. ~~Vague 1 skills + buddy + enrich liens~~ (v0.3)
2. ~~Sync TXT, historique notes, sidecar vocal clarifié~~ (v0.4)
3. ~~Sécurité Tauri, rename, RAG par vault, stores, wizard Ollama~~ (v0.5)
4. ~~Refactor audit + indexer dossier + CI release Windows~~ (v0.5.5)
5. ~~Fix démarrage Ollama Windows (chemin modèles / pas de 2e serve)~~ (v0.5.6)
6. ~~Auto-start Ollama + prompts custom extraction (favoris)~~ (v0.5.7)
7. ~~Import documents MarkItDown (PDF / Office → MD)~~ (v0.5.8)
8. ~~Cerveau Scribe : skills combinables (routeur + plans du buddy)~~ (v0.5.9)
9. ~~Vérification de nouvelle release (zip manuel, sans updater signé)~~ (v0.5.9)
10. ~~Fix prompt custom en boucle (anti-réentrée + plafond Ollama)~~ (v0.5.10)
11. ~~Pipeline IA : `/api/chat`, anti-injection, streaming, `num_ctx`, erreurs HTTP, filtre embeddings~~ (v0.6)
12. ~~RAG v3 hors vault, chunking structuré, hybrid RRF, sources sous propositions~~ (v0.6)
13. ~~19 skills + modes + aperçu / ancrage avant application~~ (v0.6)
14. Templates / graph · E2E Tauri
15. Bundling NSIS + updater (+ Authenticode) · builds Linux

Détail plan : [Docs/CyberScribe_Notes_Plan.md](Docs/CyberScribe_Notes_Plan.md).

## Licence

MIT
