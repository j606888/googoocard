-- AlterTable
ALTER TABLE "Student" ADD COLUMN     "accountDeletedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "StudentAppleAccount" (
    "identity" TEXT NOT NULL,
    "refreshToken" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudentAppleAccount_pkey" PRIMARY KEY ("identity")
);
