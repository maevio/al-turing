# Trademarks

The name **al:turing** and its logos identify the official project. They are not licensed under the GNU General Public
License: as section 7(e) of the [license](LICENSE) permits, it grants no rights to use them.

## What is covered

- The name “al:turing” and names that can be confused with it, such as “alturing”.
- The artwork: `assets/brand-hero.png`, `assets/desktop-icon.png`, `assets/desktop-icon.ico`,
  `assets/installer-icon.png`, `src/ui/brand-logo.png` and the app icons generated from them in `src-tauri/icons/`.
  These files are © 2026 maevio, all rights reserved. They are part of the repository so that the official app can be
  built from it.

## Allowed without asking

- Using the name to refer to the project, for example in articles, reviews, package lists or comparisons.
- Saying that a work is based on al:turing (“a fork of al:turing”, “based on al:turing”), as long as it is clear that the
  work is not the official project.
- Passing on unmodified official releases and unmodified copies of this repository, with the name and the logos as they
  are.

## Not allowed without written permission

- Using the name or the logos for a modified version, a fork or another product.
- Using them in a way that suggests an endorsement by the project or a connection with it.
- Changing the logos or using them in other artwork.

## Forks

A fork that is passed on in modified form needs its own name and its own icons, so that nobody confuses it with the
official app or mixes up the data of both. Change at least:

- the product name in `src/app/product.ts`, and `productName` and the window title in `src-tauri/tauri.conf.json`;
- the app identifier (`identifier`) and the link scheme (`alturing://`, `plugins.deep-link`) in
  `src-tauri/tauri.conf.json`, so that the fork uses a data folder and links of its own;
- the artwork listed above; `npm run icons` generates the app icons from new files in `assets/`;
- the name in the README and in the documentation.

The GPL applies to the code of the fork as before.

## Questions

Requests for permission and questions go to the issues of this repository.
