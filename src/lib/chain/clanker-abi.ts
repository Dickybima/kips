// Generated from clanker-sdk@5.1.1 (MIT): only the Clanker v5 functions and events
// KIPS uses, so the site does not bundle the whole SDK. Regenerate with
// scripts/gen-clanker-abi.mjs after an SDK upgrade.

export const clankerFactoryAbi = [
  {
    "type": "function",
    "name": "creatorRights",
    "inputs": [
      {
        "name": "token",
        "type": "address",
        "internalType": "address"
      }
    ],
    "outputs": [
      {
        "name": "rights",
        "type": "tuple",
        "internalType": "struct TaxLaunchpadFactoryCore.CreatorRights",
        "components": [
          {
            "name": "originalCreator",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "currentCreator",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "pendingCreator",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "creatorFeeRecipient",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "poolId",
            "type": "bytes32",
            "internalType": "PoolId"
          },
          {
            "name": "metadataEditable",
            "type": "bool",
            "internalType": "bool"
          }
        ]
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "launchCreationEnabled",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "bool",
        "internalType": "bool"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "nativeLaunchFee",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "launchSupply",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "tickSpacing",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "int24",
        "internalType": "int24"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "taxPolicy",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "tuple",
        "internalType": "struct TaxFeeMath.TaxPolicy",
        "components": [
          {
            "name": "taxFeeBounds",
            "type": "tuple",
            "internalType": "struct TaxFeeMath.TaxFeeBounds",
            "components": [
              {
                "name": "minimumBuyTaxRate",
                "type": "uint32",
                "internalType": "uint32"
              },
              {
                "name": "maximumBuyTaxRate",
                "type": "uint32",
                "internalType": "uint32"
              },
              {
                "name": "minimumSellTaxRate",
                "type": "uint32",
                "internalType": "uint32"
              },
              {
                "name": "maximumSellTaxRate",
                "type": "uint32",
                "internalType": "uint32"
              }
            ]
          },
          {
            "name": "protocolFeeConfiguration",
            "type": "tuple",
            "internalType": "struct TaxFeeMath.ProtocolFeeConfiguration",
            "components": [
              {
                "name": "protocolTaxShare",
                "type": "uint32",
                "internalType": "uint32"
              },
              {
                "name": "minimumProtocolFeeRate",
                "type": "uint32",
                "internalType": "uint32"
              },
              {
                "name": "maximumProtocolFeeRate",
                "type": "uint32",
                "internalType": "uint32"
              },
              {
                "name": "protocolFeeRecipient",
                "type": "address",
                "internalType": "address"
              }
            ]
          },
          {
            "name": "antiSnipeConfiguration",
            "type": "tuple",
            "internalType": "struct TaxFeeMath.AntiSnipeConfiguration",
            "components": [
              {
                "name": "startTotalFeeRate",
                "type": "uint32",
                "internalType": "uint32"
              },
              {
                "name": "windowSeconds",
                "type": "uint32",
                "internalType": "uint32"
              }
            ]
          },
          {
            "name": "minimumDividendHoldingRequirement",
            "type": "uint256",
            "internalType": "uint256"
          }
        ]
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "isLaunchToken",
    "inputs": [
      {
        "name": "token",
        "type": "address",
        "internalType": "address"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "bool",
        "internalType": "bool"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "configVersion",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint64",
        "internalType": "uint64"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "event",
    "name": "Launched",
    "inputs": [
      {
        "name": "token",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      },
      {
        "name": "poolId",
        "type": "bytes32",
        "indexed": true,
        "internalType": "PoolId"
      },
      {
        "name": "originalCreator",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      },
      {
        "name": "quoteToken",
        "type": "address",
        "indexed": false,
        "internalType": "address"
      },
      {
        "name": "launchSupply",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      },
      {
        "name": "tickSpacing",
        "type": "int24",
        "indexed": false,
        "internalType": "int24"
      }
    ],
    "anonymous": false
  }
] as const;

export const clankerHookAbi = [
  {
    "type": "function",
    "name": "poolConfig",
    "inputs": [
      {
        "name": "poolId",
        "type": "bytes32",
        "internalType": "PoolId"
      }
    ],
    "outputs": [
      {
        "name": "initialized",
        "type": "bool",
        "internalType": "bool"
      },
      {
        "name": "tokenIsCurrency0",
        "type": "bool",
        "internalType": "bool"
      },
      {
        "name": "token",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "quoteToken",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "currentCreator",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "creatorFeeRecipient",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "protocolFeeConfiguration",
        "type": "tuple",
        "internalType": "struct TaxFeeMath.ProtocolFeeConfiguration",
        "components": [
          {
            "name": "protocolTaxShare",
            "type": "uint32",
            "internalType": "uint32"
          },
          {
            "name": "minimumProtocolFeeRate",
            "type": "uint32",
            "internalType": "uint32"
          },
          {
            "name": "maximumProtocolFeeRate",
            "type": "uint32",
            "internalType": "uint32"
          },
          {
            "name": "protocolFeeRecipient",
            "type": "address",
            "internalType": "address"
          }
        ]
      },
      {
        "name": "antiSnipeConfiguration",
        "type": "tuple",
        "internalType": "struct TaxFeeMath.AntiSnipeConfiguration",
        "components": [
          {
            "name": "startTotalFeeRate",
            "type": "uint32",
            "internalType": "uint32"
          },
          {
            "name": "windowSeconds",
            "type": "uint32",
            "internalType": "uint32"
          }
        ]
      },
      {
        "name": "launchTime",
        "type": "uint48",
        "internalType": "uint48"
      },
      {
        "name": "antiSnipeEnabled",
        "type": "bool",
        "internalType": "bool"
      },
      {
        "name": "integratorFeeRecipient",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "dividend",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "taxConfiguration",
        "type": "tuple",
        "internalType": "struct TaxFeeMath.TaxConfiguration",
        "components": [
          {
            "name": "buyTaxRate",
            "type": "uint32",
            "internalType": "uint32"
          },
          {
            "name": "sellTaxRate",
            "type": "uint32",
            "internalType": "uint32"
          },
          {
            "name": "creatorAllocationShare",
            "type": "uint32",
            "internalType": "uint32"
          },
          {
            "name": "burnAllocationShare",
            "type": "uint32",
            "internalType": "uint32"
          },
          {
            "name": "dividendAllocationShare",
            "type": "uint32",
            "internalType": "uint32"
          },
          {
            "name": "integratorAllocationShare",
            "type": "uint32",
            "internalType": "uint32"
          },
          {
            "name": "minimumDividendHolding",
            "type": "uint256",
            "internalType": "uint256"
          }
        ]
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "effectiveFeeRates",
    "inputs": [
      {
        "name": "poolId",
        "type": "bytes32",
        "internalType": "PoolId"
      },
      {
        "name": "isBuy",
        "type": "bool",
        "internalType": "bool"
      }
    ],
    "outputs": [
      {
        "name": "rate",
        "type": "tuple",
        "internalType": "struct TaxFeeMath.Rates",
        "components": [
          {
            "name": "quoteRate",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "burnRate",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "protocolRate",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "creatorRate",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "dividendRate",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "integratorRate",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "surchargeRate",
            "type": "uint256",
            "internalType": "uint256"
          }
        ]
      },
      {
        "name": "exactOutputRestricted",
        "type": "bool",
        "internalType": "bool"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "event",
    "name": "Trade",
    "inputs": [
      {
        "name": "poolId",
        "type": "bytes32",
        "indexed": true,
        "internalType": "PoolId"
      },
      {
        "name": "executor",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      },
      {
        "name": "referrer",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      },
      {
        "name": "quoteCurrency",
        "type": "address",
        "indexed": false,
        "internalType": "address"
      },
      {
        "name": "quoteFeeAmount",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      },
      {
        "name": "comment",
        "type": "bytes32",
        "indexed": false,
        "internalType": "bytes32"
      }
    ],
    "anonymous": false
  },
  {
    "type": "event",
    "name": "BurnTaxCredited",
    "inputs": [
      {
        "name": "poolId",
        "type": "bytes32",
        "indexed": true,
        "internalType": "PoolId"
      },
      {
        "name": "token",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      },
      {
        "name": "sink",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      },
      {
        "name": "amount",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      }
    ],
    "anonymous": false
  },
  {
    "type": "event",
    "name": "CreatorTaxCredited",
    "inputs": [
      {
        "name": "poolId",
        "type": "bytes32",
        "indexed": true,
        "internalType": "PoolId"
      },
      {
        "name": "recipient",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      },
      {
        "name": "currency",
        "type": "address",
        "indexed": false,
        "internalType": "address"
      },
      {
        "name": "amount",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      }
    ],
    "anonymous": false
  }
] as const;

export const clankerTokenAbi = [
  {
    "type": "function",
    "name": "name",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "string",
        "internalType": "string"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "symbol",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "string",
        "internalType": "string"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "decimals",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint8",
        "internalType": "uint8"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "totalSupply",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "balanceOf",
    "inputs": [
      {
        "name": "account",
        "type": "address",
        "internalType": "address"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "allowance",
    "inputs": [
      {
        "name": "owner",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "spender",
        "type": "address",
        "internalType": "address"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "approve",
    "inputs": [
      {
        "name": "spender",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "amount",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "bool",
        "internalType": "bool"
      }
    ],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "extraMetadata",
    "inputs": [
      {
        "name": "metadataKey",
        "type": "string",
        "internalType": "string"
      }
    ],
    "outputs": [
      {
        "name": "metadataValue",
        "type": "string",
        "internalType": "string"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "contractURI",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "string",
        "internalType": "string"
      }
    ],
    "stateMutability": "view"
  }
] as const;

export const clankerEscrowAbi = [
  {
    "type": "function",
    "name": "owed",
    "inputs": [
      {
        "name": "recipient",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "currency",
        "type": "address",
        "internalType": "address"
      }
    ],
    "outputs": [
      {
        "name": "claimableAmount",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "event",
    "name": "Credited",
    "inputs": [
      {
        "name": "recipient",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      },
      {
        "name": "currency",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      },
      {
        "name": "amount",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      }
    ],
    "anonymous": false
  },
  {
    "type": "event",
    "name": "Claimed",
    "inputs": [
      {
        "name": "recipient",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      },
      {
        "name": "currency",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      },
      {
        "name": "destination",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      },
      {
        "name": "amount",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      }
    ],
    "anonymous": false
  }
] as const;

