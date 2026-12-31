# Changelog

## [1.9.0](https://github.com/mritunjaylive/Sanchay/compare/v1.8.0...v1.9.0) (2026-12-31)


### Features

* **ui:** revamp Home and Daily screens with day boxes and row actions ([c14f72e](https://github.com/mritunjaylive/Sanchay/commit/c14f72e3df41a048f7adc955f7f750a06ebd61a0))

## [1.8.0](https://github.com/mritunjaylive/Sanchay/compare/v1.7.0...v1.8.0) (2026-12-30)


### Features

* **ui:** apply revamp tokens, widths, full-height sidebar, and phone dock ([4205afb](https://github.com/mritunjaylive/Sanchay/commit/4205afb7f34329b86b28656f73301ecd41c6a4c4))
* **ui:** apply revamp tokens, widths, full-height sidebar, and phone dock ([933f8ad](https://github.com/mritunjaylive/Sanchay/commit/933f8ad82951228c59c20bfbfba0620800b6082a))


### Bug Fixes

* **ui:** exact mockup hex tokens, zero-tint default, 320px brand, Hindi hint ([8b8cd67](https://github.com/mritunjaylive/Sanchay/commit/8b8cd676ab55fd1ec57699d2622fe0c1e3583216))
* **ui:** remove nav headings, flatten More sheet, limit teal to actions ([f2e4432](https://github.com/mritunjaylive/Sanchay/commit/f2e443201dd72af3ecdf1c445a555b8973179a13))

## [1.7.0](https://github.com/mritunjaylive/Sanchay/compare/v1.6.1...v1.7.0) (2026-12-30)


### Features

* **settings:** redesign Settings, inline Profile, About, and avatar menu ([d43bb64](https://github.com/mritunjaylive/Sanchay/commit/d43bb64337d7690d294d76b559f8e257a28dc208))
* **settings:** redesign Settings, profile and avatar menu ([da561cc](https://github.com/mritunjaylive/Sanchay/commit/da561cc62fd3420161f11c0fd49f5d1e5cfd217d))


### Bug Fixes

* **settings:** restore helper notes, fix mobile row layout, and update E2E selectors ([91028b6](https://github.com/mritunjaylive/Sanchay/commit/91028b651b0bee5fa395f715cd389d10fefbd86f))

## [1.6.1](https://github.com/mritunjaylive/Sanchay/compare/v1.6.0...v1.6.1) (2026-12-29)


### Bug Fixes

* **profile:** require confirmation before claiming or changing username ([aeb729d](https://github.com/mritunjaylive/Sanchay/commit/aeb729d61b13ed0de5ce31193673421a7bd7b485))
* **profile:** require confirmation before claiming or changing username ([4262caf](https://github.com/mritunjaylive/Sanchay/commit/4262caf6471b0fecf7109a2131f5cef79f6ca4b6))

## [1.6.0](https://github.com/mritunjaylive/Sanchay/compare/v1.5.0...v1.6.0) (2026-12-29)


### Features

* bank statement pdf import ([017f4a4](https://github.com/mritunjaylive/Sanchay/commit/017f4a463cc839f7b5b1d3abc3b749c82f34dff1))
* **import:** add lazy on-device PDF import with mapping and row editing ([8dd3612](https://github.com/mritunjaylive/Sanchay/commit/8dd36120b0090c2fc21d1ec2dfd973481d5e74b5))


### Bug Fixes

* **import:** preserve PDF columns by x-position, save atomically, and convert FX ([3f482d3](https://github.com/mritunjaylive/Sanchay/commit/3f482d31fb53457ab7147db7c77ce21ff252f263))

## [1.5.0](https://github.com/mritunjaylive/Sanchay/compare/v1.4.1...v1.5.0) (2026-12-29)


### Features

* **nav:** consolidate data, backup, import, and export into Settings ([7c791b5](https://github.com/mritunjaylive/Sanchay/commit/7c791b50ce562571ab8a2880a5bc4e4411c59e8d))
* **nav:** consolidate data, backup, import, and export into Settings ([9c939f2](https://github.com/mritunjaylive/Sanchay/commit/9c939f29648ca49bd48611fdedf65d0607e55da5))


### Bug Fixes

* **settings:** reset tab on bare /settings and embed Import/Export cleanly ([45aa0b1](https://github.com/mritunjaylive/Sanchay/commit/45aa0b117b3a9c827546beb5c9fcdba79f506362))

## [1.4.1](https://github.com/mritunjaylive/Sanchay/compare/v1.4.0...v1.4.1) (2026-12-29)


### Bug Fixes

* **auth:** harden email-change RPC grants, hook cooldown guard, and copy ([1eb4d00](https://github.com/mritunjaylive/Sanchay/commit/1eb4d00cd4fd8a0a4601ec6fca6cc660ba126306))
* **auth:** harden email-change RPC grants, hook cooldown guard, and copy ([34cc044](https://github.com/mritunjaylive/Sanchay/commit/34cc044ff09bb3858556633f9b2c24a7f199d89c))

## [1.4.0](https://github.com/mritunjaylive/Sanchay/compare/v1.3.0...v1.4.0) (2026-12-29)


### Features

* **auth:** add email change with 365-day limit (disabled by default) ([3d49a25](https://github.com/mritunjaylive/Sanchay/commit/3d49a2539d7496806f6f6f8eb712b01e30d715b2))
* **auth:** add flagged email change with 365-day limit and hook tests ([471ec89](https://github.com/mritunjaylive/Sanchay/commit/471ec893ddeef3f95103bd3bc2ef61a5554c9787))


### Bug Fixes

* **auth:** handle cross-device email change, web redirect, and masked cooldown date ([32edac4](https://github.com/mritunjaylive/Sanchay/commit/32edac461a40fa0a51b2ee1557d5caa4cae53d98))
* **auth:** tie-break email_change_events ordering by id desc ([90b6586](https://github.com/mritunjaylive/Sanchay/commit/90b65866f3d998daf992c319ee1fc718d0e08388))

## [1.3.0](https://github.com/mritunjaylive/Sanchay/compare/v1.2.1...v1.3.0) (2026-12-28)


### Features

* add server-enforced usernames and lazy EditProfileModal ([46dcdbd](https://github.com/mritunjaylive/Sanchay/commit/46dcdbd5688db331083e9565f1207816254465f5))
* **profile:** add server-enforced usernames and lazy EditProfileModal ([4ae3bc0](https://github.com/mritunjaylive/Sanchay/commit/4ae3bc0a3d8e2193ae2b75940c810498039e3a99))


### Bug Fixes

* **username:** trim before stripping @, reset RPC guard flag, and fix pgTAP plan count ([669d7be](https://github.com/mritunjaylive/Sanchay/commit/669d7be332f4eb57db086cc775c3db8035cb1530))

## [1.2.1](https://github.com/mritunjaylive/Sanchay/compare/v1.2.0...v1.2.1) (2026-12-28)


### Bug Fixes

* **backup:** store failure reasons as i18n codes with fallback ([1b2efa7](https://github.com/mritunjaylive/Sanchay/commit/1b2efa7f574d462f8f852fe4958ea956d079bffe))
* translate automatic backup errors ([72d6fee](https://github.com/mritunjaylive/Sanchay/commit/72d6fee6270c32bfeed0f3c75fef9c1aa8cb8033))

## [1.2.0](https://github.com/mritunjaylive/Sanchay/compare/v1.1.1...v1.2.0) (2026-12-28)


### Features

* add automatic encrypted backup ([8bf267b](https://github.com/mritunjaylive/Sanchay/commit/8bf267b4f6549f1c2f53b4e81c7f072082cf68e7))
* **backup:** add local-folder auto backup with non-extractable CryptoKey ([b58a98a](https://github.com/mritunjaylive/Sanchay/commit/b58a98aabb049930c2ec297defb2af7fa91e462d))
* **backup:** run due backups on unlock, show cleared-key notice, polish card ([197fdb4](https://github.com/mritunjaylive/Sanchay/commit/197fdb414a80bc630e26597bfceeb6ede4d0c7b6))

## [1.1.1](https://github.com/mritunjaylive/Sanchay/compare/v1.1.0...v1.1.1) (2026-12-28)


### Bug Fixes

* **people:** unify IOU history sign and color convention ([4aa3bc7](https://github.com/mritunjaylive/Sanchay/commit/4aa3bc76d0a4211d5677c9a4eced1d50a5ccfde5))
* **settings:** shorten Privacy tab label on phones ([17c0ab8](https://github.com/mritunjaylive/Sanchay/commit/17c0ab8b18e72c3868b70d5e185848a0cf990685))
* **settings:** show peeking next tab fade and shorten search placeholder ([565fb49](https://github.com/mritunjaylive/Sanchay/commit/565fb49cdd05424b4f96ec5a45a4dc62b7f4ba4f))
* unify IOU history signs and tidy settings tabs ([e60acf2](https://github.com/mritunjaylive/Sanchay/commit/e60acf2d521000103f26bac0c95aa3889b7c7c1d))
