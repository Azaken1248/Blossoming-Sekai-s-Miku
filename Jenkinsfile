def ask(String request, boolean answer = false) {
    withEnv(["REQUEST=${request}"]) {
        return sh(
            script: 'printf "%s\\n" "$REQUEST" | sudo -n -u "$MIKU_OWNER" /usr/local/sbin/miku-release',
            returnStdout: answer,
        )
    }
}

pipeline {
    agent none
    options {
        buildDiscarder(logRotator(numToKeepStr: '50'))
        skipDefaultCheckout()
    }
    triggers {
        githubPush()
        pollSCM('H/30 * * * *')
    }
    stages {
        stage('Staging') {
            agent { label 'miku-release' }
            options { timeout(time: 2, unit: 'HOURS') }
            steps {
                milestone 1
                script {
                    env.RELEASE = checkout(scm).GIT_COMMIT
                    env.VERSION = sh(script: 'ops/jenkins/release-version', returnStdout: true).trim()
                    currentBuild.displayName = "#${env.BUILD_NUMBER} ${env.VERSION ?: env.RELEASE.take(7)}"
                    ask("stage ${env.RELEASE}")
                    env.CHANGES = ask("changes ${env.RELEASE}", true).trim()
                    def next = env.VERSION ? "Release ${env.VERSION}" : 'Staging only: it goes live with the next release'
                    currentBuild.description = "${next}\n${env.CHANGES}"
                    echo currentBuild.description
                }
            }
        }
        stage('Approve') {
            when { expression { env.VERSION ? true : false } }
            options { timeout(time: 14, unit: 'DAYS') }
            steps {
                script {
                    def byHand = !env.CHANGES.startsWith('Checks: automatic')
                    def answer = null
                    while (answer == null || (byHand && !answer.CHECKLIST)) {
                        answer = input(
                            message: "${env.VERSION} passed on staging. Release it? The build page lists what changes.",
                            ok: 'Approve',
                            submitterParameter: 'APPROVER',
                            parameters: [
                                booleanParam(
                                    name: 'CHECKLIST',
                                    defaultValue: false,
                                    description: byHand
                                        ? 'Needed: I went through the pre-deploy checklist in the test server'
                                        : 'Not needed for this change',
                                ),
                            ],
                        )
                    }
                    env.APPROVER = answer.APPROVER
                }
                milestone 2
            }
        }
        stage('Live') {
            when {
                beforeAgent true
                expression { env.VERSION ? true : false }
            }
            agent { label 'miku-release' }
            options { timeout(time: 2, unit: 'HOURS') }
            steps {
                script { ask("release ${env.RELEASE} ${env.APPROVER}") }
            }
        }
    }
}
