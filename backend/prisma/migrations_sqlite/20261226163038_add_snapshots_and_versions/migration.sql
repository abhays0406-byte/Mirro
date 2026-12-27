-- CreateTable
CREATE TABLE "BoardUpdate" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "boardId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "update" BLOB NOT NULL,
    "hash" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BoardUpdate_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "Board" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BoardSnapshot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "boardId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "state" BLOB NOT NULL,
    "stateHash" TEXT NOT NULL,
    "objectCount" INTEGER NOT NULL DEFAULT 0,
    "metadata" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BoardSnapshot_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "Board" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BoardVersion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "boardId" TEXT NOT NULL,
    "snapshotId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'MANUAL',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BoardVersion_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "Board" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BoardVersion_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "BoardSnapshot" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BoardVersion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "BoardUpdate_boardId_sequence_idx" ON "BoardUpdate"("boardId", "sequence");

-- CreateIndex
CREATE INDEX "BoardUpdate_boardId_createdAt_idx" ON "BoardUpdate"("boardId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "BoardUpdate_boardId_sequence_key" ON "BoardUpdate"("boardId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "BoardUpdate_boardId_hash_key" ON "BoardUpdate"("boardId", "hash");

-- CreateIndex
CREATE INDEX "BoardSnapshot_boardId_sequence_idx" ON "BoardSnapshot"("boardId", "sequence");

-- CreateIndex
CREATE INDEX "BoardSnapshot_boardId_createdAt_idx" ON "BoardSnapshot"("boardId", "createdAt");

-- CreateIndex
CREATE INDEX "BoardVersion_boardId_createdAt_idx" ON "BoardVersion"("boardId", "createdAt");

-- CreateIndex
CREATE INDEX "BoardVersion_snapshotId_idx" ON "BoardVersion"("snapshotId");
