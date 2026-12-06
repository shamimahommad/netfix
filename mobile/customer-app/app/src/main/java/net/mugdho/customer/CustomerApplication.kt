package net.mugdho.customer

import android.app.Application
import net.mugdho.customer.core.network.NetworkModule
import net.mugdho.customer.core.repository.MugdhoRepository
import net.mugdho.customer.core.storage.TokenStore

class CustomerApplication : Application() {
    lateinit var tokenStore: TokenStore
        private set

    lateinit var repository: MugdhoRepository
        private set

    override fun onCreate() {
        super.onCreate()
        tokenStore = TokenStore(this)
        val networkModule = NetworkModule(tokenStore)
        repository = MugdhoRepository(networkModule, tokenStore)
    }
}
