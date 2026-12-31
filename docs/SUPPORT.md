# Maintaining the support page

The support page links to [GitHub Sponsors](https://github.com/sponsors/kazcfz). Its Crypto accordion uses the packaged [network configuration](../ui/networks.json), [logos](../ui/networks/) and [QR images](../ui/qr/). All five groups are ordered as configured. Each has one receiving address, one QR asset and an ordered list of networks. The first network supplies the representative icon. The page only copies an address in response to a click. It performs no wallet connection, transaction, network lookup or tracking.

## Adding an EVM network

1. Obtain the owner's explicit confirmation that the same receiving account and wallet support the network. Verify its production network and name against official documentation, including [MetaMask's network list](https://support.metamask.com/configure/networks/how-to-add-a-custom-network-rpc/). [Circle's Arc launch](https://www.circle.com/pressroom/circle-launches-arc-mainnet-an-economic-operating-system-for-the-internet) and [Monad's network documentation](https://docs.monad.xyz/developer-essentials/network-information) identify their mainnets.
2. Add a licensed local SVG to `ui/networks/` and record the source. Append an object with a unique `id`, display `name` and local `icon` filename to the first group's `networks` array. Keep Ethereum first. Leave the group ID, address and QR untouched. Both the row and dialog read this array and wrap automatically.
3. Update the expected name order in `tests/ui.spec.js`, rebuild, and check the expanded list, dialog, and both copy buttons at narrow and wide widths.

An [EVM address](https://support.metamask.com/more-web3/learn/the-ethereum-address-format-and-why-it-matters-when-using-metamask/) does not identify a network or imply shared balances. [MetaMask multichain accounts](https://support.metamask.com/configure/accounts/multichain-accounts/) use separate address formats on other networks. See the [Stellar guidance](https://support.metamask.com/configure/networks/stellar/) for trustlines. Confirm the intended asset and network before any transfer.

## Address changes and QR verification

Review any address change against the owner's original case-sensitive text. Validate the format locally before generation. The initial five addresses were checked using EIP-55 for Ethereum, mainnet Bech32 witness version 0 and a 20-byte program for Bitcoin, canonical 32-byte Base58 for Solana, Base58Check with prefix `0x41` for Tron, and a Stellar account StrKey with CRC16-XModem. Solana has no embedded checksum. These checks cannot establish ownership, account activation or acceptance of an asset. No test transfer is needed.

Only a changed address or representative logo requires rebuilding the corresponding QR. From the project root, with the usual development dependencies and Playwright Chromium installed, run the following commands.

```sh
npm install --ignore-scripts --prefix dist/tooling qrcode-generator@2.0.4
node scripts/qr.js
npm run build
npx playwright test tests/ui.spec.js --project=chromium --grep "offline support"
```

The generator writes deterministic SVGs for all five groups. Each encodes exactly the plain address in QR version 6, [error correction H](https://www.qrcode.com/en/about/error_correction.html). The 41-module symbol has a four-module white border. A five-module logo sits on a seven-module white square clear of the finder, timing and alignment patterns. Normal display size is 245 CSS pixels. The [scan troubleshooting guide](https://www.qrcode.com/en/howto/trouble.html) explains why clear margins and undistorted modules matter.

The regression test opens each real dialog in Auto, Light and Dark, captures the final branded image, checks its margins and contrast, decodes the screenshot with an independent reader and compares every character to the configuration. Also scan with a wallet or camera on target devices before publishing. Do not proceed with a payment.

## Asset sources

- The thirteen network SVGs are the background variants from [Web3 Icons](https://github.com/0xa3k5/web3icons), `@web3icons/core@4.1.1`, under the [MIT licence](../ui/networks/LICENSE.txt). The same artwork appears in the QR centers. Network names and marks belong to their respective owners.
- [Kazuhiko Arase's qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) 2.0.4 is MIT-licensed and runs only during regeneration.
- [jsQR](https://github.com/cozmo/jsQR) 1.4.0 is Apache-2.0-licensed and runs only in tests. Neither QR library ships in the extension.
