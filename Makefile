IMAGE   ?= wealthtrack
TAG     ?= latest
PORT    ?= 8080
MEMORY  ?= 512m
MEMORY_SWAP ?= 1024m
DATA    ?= $(dir $(PWD))family-wealth-tracker-data

.PHONY: install dev set-password build docker-build docker-run docker-stop clean

## install: install npm dependencies for server and web
install:
	cd server && npm install
	cd web && npm install

## dev: start server (port 3000) and web dev server (port 5173) concurrently
dev:
	DATA_FILE=$(DATA)/database.yaml \
	DATA_POINTS_FILE=$(DATA)/datapoints.csv \
	LOGS_DIR=$(DATA)/logs \
	PORT=3000 npm --prefix server run dev & \
	npm --prefix web run dev

## set-password: set the sign-in for the dev data directory
set-password:
	mkdir -p $(DATA)
	DATA_FILE=$(DATA)/database.yaml npm --prefix server run --silent set-password

## build: compile server TypeScript + Vite-build web
build:
	cd server && npm run build
	cd web && npm run build

## docker-build: build the Docker image
docker-build:
	docker build -t $(IMAGE):$(TAG) .

## docker-run: run the Docker image, mounting ./data as /data
docker-run:
	mkdir -p $(DATA)
	docker run -d \
		--name $(IMAGE) \
		--memory=$(MEMORY) --memory-swap=$(MEMORY_SWAP) \
		-p $(PORT):8080 \
		-v $(DATA):/data \
		$(IMAGE):$(TAG)
	@echo "Running at http://localhost:$(PORT)"

## docker-stop: stop and remove the container
docker-stop:
	docker stop $(IMAGE) && docker rm $(IMAGE)

## clean: remove build artefacts
clean:
	rm -rf server/dist web/dist web/.vite web/tsconfig.tsbuildinfo
