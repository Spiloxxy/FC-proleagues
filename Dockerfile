# Use official Node LTS
FROM node:20-alpine

# Create app directory
WORKDIR /app

# Install dependencies
COPY package*.json ./
RUN npm ci --omit=dev

# Copy source
COPY . .

# Build step (none needed for pure Express)

# Expose port
EXPOSE 3000

# Run the server
CMD ["node", "server.js"]
