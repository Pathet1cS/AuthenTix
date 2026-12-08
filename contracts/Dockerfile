# Local Hardhat chain (chain id 31337) for development and testing.
FROM node:20-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY hardhat.config.ts tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
RUN npx hardhat compile
EXPOSE 8545
CMD ["npx", "hardhat", "node", "--hostname", "0.0.0.0", "--port", "8545"]
