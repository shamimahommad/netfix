package net.mugdho.isp

import android.app.Application
import net.mugdho.isp.core.network.NetworkModule
import net.mugdho.isp.core.repository.IspRepository
import net.mugdho.isp.core.state.IspStore
import net.mugdho.isp.core.storage.TokenStore

class IspApplication : Application() {
    lateinit var tokenStore: TokenStore
        private set

    lateinit var networkModule: NetworkModule
        private set

    lateinit var repository: IspRepository
        private set

    lateinit var store: IspStore
        private set

    override fun onCreate() {
        super.onCreate()
        tokenStore = TokenStore(this)
        networkModule = NetworkModule(tokenStore)
        repository = IspRepository(networkModule, tokenStore)
        store = IspStore()
        repository.getCachedMe()?.let { store.setMe(it) }
    }
}
